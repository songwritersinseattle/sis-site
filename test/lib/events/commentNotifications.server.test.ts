import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { sentMail, sentSubjects, textOf } from "~/test/mail";
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";

import {
  eventCategories,
  eventComments,
  eventHosts,
  events,
  registrations,
  registrationTiers,
  user,
} from "~/lib/db/schema";
import { notifyCommentPosted } from "~/lib/events/commentNotifications.server";
import { setEnabledNotificationTypes } from "~/lib/notifications.server";
import { eventTimes } from "~/test/events";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

let categoryCounter = 0;

async function insertEvent() {
  categoryCounter += 1;
  const [category] = await db
    .insert(eventCategories)
    .values({ name: "Open Mic", slug: `open-mic-${categoryCounter}` })
    .returning({ id: eventCategories.id });
  const [event] = await db
    .insert(events)
    .values({
      categoryId: category.id,
      originalDate: "2026-06-13",
      ...eventTimes({
        date: "2026-06-13",
        startTime: "19:00:00",
        endTime: "21:00:00",
      }),
    })
    .returning();
  return { event, categoryId: category.id };
}

async function insertUser(id: string) {
  await db
    .insert(user)
    .values({ id, name: id, email: `${id}@example.com` })
    .onConflictDoNothing();
  return id;
}

async function insertComment(
  eventId: number,
  userId: string,
  opts: {
    parentCommentId?: number | null;
    moderationStatus?: "visible" | "pending" | "hidden";
  } = {},
) {
  const [comment] = await db
    .insert(eventComments)
    .values({
      eventId,
      userId,
      body: "A comment",
      parentCommentId: opts.parentCommentId ?? null,
      ...(opts.moderationStatus && { moderationStatus: opts.moderationStatus }),
    })
    .returning();
  return comment;
}

async function confirmAttendee(
  categoryId: number,
  eventId: number,
  userId: string,
) {
  const [tier] = await db
    .insert(registrationTiers)
    .values({
      categoryId,
      name: "Attendee",
      slug: `attendee-${eventId}-${userId}`,
      requiresApproval: false,
    })
    .returning();
  await db.insert(registrations).values({
    eventId,
    tierId: tier.id,
    userId,
    status: "confirmed",
  });
}

describe("notifyCommentPosted", () => {
  it("notifies event hosts about a new top-level comment", async () => {
    const { event } = await insertEvent();
    const author = await insertUser("author");
    await insertUser("host1");
    await db.insert(eventHosts).values({ eventId: event.id, userId: "host1" });
    const comment = await insertComment(event.id, author);

    await notifyCommentPosted(comment);

    expect(sentSubjects()).toEqual([
      expect.stringMatching(/^host1@example\.com: New comment: /),
    ]);
    expect(textOf(sentMail[0])).toContain("A comment");
  });

  it("does not notify the comment's own author", async () => {
    const { event } = await insertEvent();
    const author = await insertUser("author");
    await db.insert(eventHosts).values({ eventId: event.id, userId: author });
    const comment = await insertComment(event.id, author);

    await notifyCommentPosted(comment);

    expect(sentMail).toEqual([]);
  });

  it("notifies confirmed attendees about a new top-level comment", async () => {
    const { event, categoryId } = await insertEvent();
    const author = await insertUser("author");
    await insertUser("attendee1");
    await confirmAttendee(categoryId, event.id, "attendee1");
    const comment = await insertComment(event.id, author);

    await notifyCommentPosted(comment);

    expect(sentSubjects()).toEqual([
      expect.stringMatching(/^attendee1@example\.com: New comment: /),
    ]);
    expect(textOf(sentMail[0])).toContain("which you're attending");
  });

  it("notifies a host as a host only, not also as an attendee", async () => {
    const { event, categoryId } = await insertEvent();
    const author = await insertUser("author");
    await insertUser("host1");
    await db.insert(eventHosts).values({ eventId: event.id, userId: "host1" });
    await confirmAttendee(categoryId, event.id, "host1");
    const comment = await insertComment(event.id, author);

    await notifyCommentPosted(comment);

    expect(sentSubjects()).toEqual([
      expect.stringMatching(/^host1@example\.com: New comment: /),
    ]);
    expect(textOf(sentMail[0])).not.toContain("which you're attending");
  });

  it("respects a host's hostComment opt-out", async () => {
    const { event } = await insertEvent();
    const author = await insertUser("author");
    await insertUser("host1");
    await setEnabledNotificationTypes("host1", []);
    await db.insert(eventHosts).values({ eventId: event.id, userId: "host1" });
    const comment = await insertComment(event.id, author);

    await notifyCommentPosted(comment);

    expect(sentMail).toEqual([]);
  });

  it("respects an attendee's eventComment opt-out", async () => {
    const { event, categoryId } = await insertEvent();
    const author = await insertUser("author");
    await insertUser("attendee1");
    await setEnabledNotificationTypes("attendee1", []);
    await confirmAttendee(categoryId, event.id, "attendee1");
    const comment = await insertComment(event.id, author);

    await notifyCommentPosted(comment);

    expect(sentMail).toEqual([]);
  });

  it("notifies a thread participant as a participant only, even if they also host the event", async () => {
    const { event } = await insertEvent();
    const original = await insertUser("original");
    const replier = await insertUser("replier");
    await insertUser("host1");
    // "original" hosts the event too — should still get only the more
    // specific commentReply notification, not also a separate hostComment.
    await db.insert(eventHosts).values({ eventId: event.id, userId: original });
    await db.insert(eventHosts).values({ eventId: event.id, userId: "host1" });
    const parent = await insertComment(event.id, original);

    const reply = await insertComment(event.id, replier, {
      parentCommentId: parent.id,
    });
    await notifyCommentPosted(reply);

    // "host1" isn't part of the thread, so they still get the plain host
    // notification — only "original" is deduped onto commentReply instead.
    expect(sentSubjects().sort()).toEqual([
      expect.stringMatching(/^host1@example\.com: New comment: /),
      expect.stringMatching(/^original@example\.com: New reply: /),
    ]);
  });

  it("notifies a thread participant who isn't the immediate parent's author", async () => {
    const { event } = await insertEvent();
    const original = await insertUser("original");
    const midReplier = await insertUser("midReplier");
    const lastReplier = await insertUser("lastReplier");
    const root = await insertComment(event.id, original);
    const midReply = await insertComment(event.id, midReplier, {
      parentCommentId: root.id,
    });

    const lastReply = await insertComment(event.id, lastReplier, {
      parentCommentId: midReply.id,
    });
    await notifyCommentPosted(lastReply);

    expect(sentSubjects().sort()).toEqual([
      expect.stringMatching(/^midReplier@example\.com: New reply: /),
      expect.stringMatching(/^original@example\.com: New reply: /),
    ]);
  });

  it("respects a thread participant's commentReply opt-out", async () => {
    const { event } = await insertEvent();
    const original = await insertUser("original");
    const replier = await insertUser("replier");
    await setEnabledNotificationTypes("original", []);
    const parent = await insertComment(event.id, original);

    const reply = await insertComment(event.id, replier, {
      parentCommentId: parent.id,
    });
    await notifyCommentPosted(reply);

    expect(sentMail).toEqual([]);
  });

  it("sends no notifications for a comment that isn't visible", async () => {
    const { event } = await insertEvent();
    const author = await insertUser("author");
    await insertUser("host1");
    await db.insert(eventHosts).values({ eventId: event.id, userId: "host1" });
    const comment = await insertComment(event.id, author, {
      moderationStatus: "pending",
    });

    await notifyCommentPosted(comment);

    expect(sentMail).toEqual([]);
  });
});
