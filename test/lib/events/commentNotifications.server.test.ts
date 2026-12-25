import {
  vi,
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";
import type {
  sendHostCommentNotification,
  sendEventCommentNotification,
  sendCommentReplyNotification,
} from "~/lib/events/emails.server";

const {
  mockSendHostCommentNotification,
  mockSendEventCommentNotification,
  mockSendCommentReplyNotification,
} = vi.hoisted(() => ({
  mockSendHostCommentNotification: vi
    .fn<typeof sendHostCommentNotification>()
    .mockResolvedValue(undefined),
  mockSendEventCommentNotification: vi
    .fn<typeof sendEventCommentNotification>()
    .mockResolvedValue(undefined),
  mockSendCommentReplyNotification: vi
    .fn<typeof sendCommentReplyNotification>()
    .mockResolvedValue(undefined),
}));

// A full (not partial) mock — nothing here needs the real emails.server.ts
// module, so this also sidesteps having to mock ~/lib/env for mail.server.ts.
vi.mock("~/lib/events/emails.server", () => ({
  sendHostCommentNotification: mockSendHostCommentNotification,
  sendEventCommentNotification: mockSendEventCommentNotification,
  sendCommentReplyNotification: mockSendCommentReplyNotification,
}));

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
beforeEach(() => {
  mockSendHostCommentNotification.mockClear();
  mockSendEventCommentNotification.mockClear();
  mockSendCommentReplyNotification.mockClear();
});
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

    expect(mockSendHostCommentNotification).toHaveBeenCalledTimes(1);
    const [host, , , , commentBody] =
      mockSendHostCommentNotification.mock.calls[0];
    expect(host.email).toBe("host1@example.com");
    expect(commentBody).toBe("A comment");
  });

  it("does not notify the comment's own author", async () => {
    const { event } = await insertEvent();
    const author = await insertUser("author");
    await db.insert(eventHosts).values({ eventId: event.id, userId: author });
    const comment = await insertComment(event.id, author);

    await notifyCommentPosted(comment);

    expect(mockSendHostCommentNotification).not.toHaveBeenCalled();
  });

  it("notifies confirmed attendees about a new top-level comment", async () => {
    const { event, categoryId } = await insertEvent();
    const author = await insertUser("author");
    await insertUser("attendee1");
    await confirmAttendee(categoryId, event.id, "attendee1");
    const comment = await insertComment(event.id, author);

    await notifyCommentPosted(comment);

    expect(mockSendEventCommentNotification).toHaveBeenCalledTimes(1);
    const [attendee] = mockSendEventCommentNotification.mock.calls[0];
    expect(attendee.email).toBe("attendee1@example.com");
  });

  it("notifies a host as a host only, not also as an attendee", async () => {
    const { event, categoryId } = await insertEvent();
    const author = await insertUser("author");
    await insertUser("host1");
    await db.insert(eventHosts).values({ eventId: event.id, userId: "host1" });
    await confirmAttendee(categoryId, event.id, "host1");
    const comment = await insertComment(event.id, author);

    await notifyCommentPosted(comment);

    expect(mockSendHostCommentNotification).toHaveBeenCalledTimes(1);
    expect(mockSendEventCommentNotification).not.toHaveBeenCalled();
  });

  it("respects a host's hostComment opt-out", async () => {
    const { event } = await insertEvent();
    const author = await insertUser("author");
    await insertUser("host1");
    await setEnabledNotificationTypes("host1", []);
    await db.insert(eventHosts).values({ eventId: event.id, userId: "host1" });
    const comment = await insertComment(event.id, author);

    await notifyCommentPosted(comment);

    expect(mockSendHostCommentNotification).not.toHaveBeenCalled();
  });

  it("respects an attendee's eventComment opt-out", async () => {
    const { event, categoryId } = await insertEvent();
    const author = await insertUser("author");
    await insertUser("attendee1");
    await setEnabledNotificationTypes("attendee1", []);
    await confirmAttendee(categoryId, event.id, "attendee1");
    const comment = await insertComment(event.id, author);

    await notifyCommentPosted(comment);

    expect(mockSendEventCommentNotification).not.toHaveBeenCalled();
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

    expect(mockSendCommentReplyNotification).toHaveBeenCalledTimes(1);
    const [participant] = mockSendCommentReplyNotification.mock.calls[0];
    expect(participant.email).toBe("original@example.com");

    // "host1" isn't part of the thread, so they still get the plain host
    // notification — only "original" is deduped onto commentReply instead.
    expect(mockSendHostCommentNotification).toHaveBeenCalledTimes(1);
    const [host] = mockSendHostCommentNotification.mock.calls[0];
    expect(host.email).toBe("host1@example.com");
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

    expect(mockSendCommentReplyNotification).toHaveBeenCalledTimes(2);
    const notifiedEmails = mockSendCommentReplyNotification.mock.calls
      .map(([participant]) => participant.email)
      .sort();
    expect(notifiedEmails).toEqual(
      ["original@example.com", "midReplier@example.com"].sort(),
    );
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

    expect(mockSendCommentReplyNotification).not.toHaveBeenCalled();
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

    expect(mockSendHostCommentNotification).not.toHaveBeenCalled();
    expect(mockSendEventCommentNotification).not.toHaveBeenCalled();
    expect(mockSendCommentReplyNotification).not.toHaveBeenCalled();
  });
});
