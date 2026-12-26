import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { withJobProducer } from "@ballast-js/jobs/testing";
import type { JobMessage } from "@ballast-js/jobs";
import { queue } from "~/test/jobs";
import { mailTransport } from "~/test/mail";
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";
import {
  eventCategories,
  events,
  notificationOverrides,
  user,
} from "~/lib/db/schema";
import { announceEventJob } from "~/jobs/announceEvent";
import { eventTimes } from "~/test/events";
import { claimWork } from "~/lib/workClaims.server";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

const ctx = {
  db,
  mailTransport,
  listmonk: null,
};

async function insertOptedInMember(id: string, { banned = false } = {}) {
  await db
    .insert(user)
    .values({ id, name: id, email: `${id}@example.com`, banned })
    .onConflictDoNothing();
  await db.insert(notificationOverrides).values({
    userId: id,
    notificationType: "newEvent",
    enabled: true,
  });
  return id;
}

async function insertEvent(
  overrides: Partial<typeof events.$inferInsert> = {},
) {
  const [category] = await db
    .insert(eventCategories)
    .values({ name: "Open Mic", slug: `open-mic-${Math.random()}` })
    .returning({ id: eventCategories.id });
  const [event] = await db
    .insert(events)
    .values({
      categoryId: category.id,
      originalDate: "2999-01-01",
      ...eventTimes({
        date: "2999-01-01",
        startTime: "19:00:00",
        endTime: "21:00:00",
      }),
      title: "Test Event",
      ...overrides,
    })
    .returning();
  return event;
}

const performed = () =>
  queue.queued.map(({ payload }) => (payload as { userId: string }).userId);

describe("announceEventJob.handler", () => {
  it("performs one notification job per opted-in member", async () => {
    await insertOptedInMember("u1");
    await insertOptedInMember("u2");
    const event = await insertEvent();

    await announceEventJob.handler({ eventId: event.id }, ctx);

    expect(queue.queued).toHaveLength(2);
    for (const userId of ["u1", "u2"]) {
      expect(queue.queued).toContainEqual({
        jobName: "sendNewEventNotification",
        payload: { eventId: event.id, userId },
      });
    }
  });

  it("doesn't perform a job for members who haven't opted in", async () => {
    await db
      .insert(user)
      .values({ id: "u1", name: "u1", email: "u1@example.com" });
    const event = await insertEvent();

    await announceEventJob.handler({ eventId: event.id }, ctx);

    expect(queue.queued).toEqual([]);
  });

  it("doesn't perform a job for banned members", async () => {
    await insertOptedInMember("u1");
    await insertOptedInMember("u2", { banned: true });
    const event = await insertEvent();

    await announceEventJob.handler({ eventId: event.id }, ctx);

    expect(performed()).toEqual(["u1"]);
  });

  it("does nothing for an event that no longer exists", async () => {
    await insertOptedInMember("u1");

    await announceEventJob.handler({ eventId: 999999 }, ctx);

    expect(queue.queued).toEqual([]);
  });

  it("doesn't re-fan-out when the trigger is delivered again after a full run", async () => {
    await insertOptedInMember("u1");
    const event = await insertEvent();

    await announceEventJob.handler({ eventId: event.id }, ctx);
    queue.reset();
    await announceEventJob.handler({ eventId: event.id }, ctx);

    expect(queue.queued).toEqual([]);
  });

  it("on a failure, enqueues everyone else, and a redelivery enqueues only the member that failed (no duplicates)", async () => {
    for (const id of ["u1", "u2", "u3"]) await insertOptedInMember(id);
    const event = await insertEvent();
    const attempted: string[] = [];
    const perform = async ({ payload }: JobMessage) => {
      attempted.push((payload as { userId: string }).userId);
      if ((payload as { userId: string }).userId === "u2") {
        throw new Error("delivery failed");
      }
    };

    await expect(
      withJobProducer({ perform }, () =>
        announceEventJob.handler({ eventId: event.id }, ctx),
      ),
    ).rejects.toThrow("Couldn't enqueue the announcement");
    // Everyone was tried.
    expect([...attempted].sort()).toEqual(["u1", "u2", "u3"]);

    queue.reset();
    await announceEventJob.handler({ eventId: event.id }, ctx);

    // Only the one that failed.
    expect(performed()).toEqual(["u2"]);
  });

  it("lets a redelivered trigger pick up members a dead run claimed, once its lease has run out", async () => {
    await insertOptedInMember("u1");
    const event = await insertEvent();
    // A run that claimed the member and then died before enqueueing.
    await claimWork(
      "announce-event",
      [`new-event-announcement:${event.id}:u1`],
      { now: new Date(Date.now() - 10 * 60 * 1000), leaseMs: 3 * 60 * 1000 },
    );

    await announceEventJob.handler({ eventId: event.id }, ctx);

    expect(performed()).toEqual(["u1"]);
  });

  it("doesn't take a member another run claimed moments ago", async () => {
    await insertOptedInMember("u1");
    const event = await insertEvent();
    await claimWork(
      "announce-event",
      [`new-event-announcement:${event.id}:u1`],
      { now: new Date(), leaseMs: 3 * 60 * 1000 },
    );

    await announceEventJob.handler({ eventId: event.id }, ctx);

    expect(queue.queued).toEqual([]);
  });

  it("enqueues a large membership several at a time", async () => {
    for (let i = 1; i <= 60; i++) await insertOptedInMember(`m${i}`);
    const event = await insertEvent();
    let running = 0;
    let peak = 0;
    let sent = 0;
    const perform = async () => {
      sent += 1;
      running += 1;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, 2));
      running -= 1;
    };

    await withJobProducer({ perform }, () =>
      announceEventJob.handler({ eventId: event.id }, ctx),
    );

    expect(sent).toBe(60);
    expect(peak).toBeGreaterThan(1);
  });
});
