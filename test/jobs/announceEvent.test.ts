import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
  vi,
} from "vitest";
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
import { mockSendMail } from "~/test/mailTransport";

const { performMock } = vi.hoisted(() => ({
  performMock: vi.fn<(payload: unknown) => Promise<void>>(),
}));

vi.mock("~/jobs/sendNewEventNotification", () => ({
  sendNewEventNotificationJob: { perform: performMock },
}));

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

beforeEach(() => {
  performMock.mockReset();
  performMock.mockResolvedValue(undefined);
});

const ctx = {
  db,
  mailTransport: { sendMail: mockSendMail() },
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
  performMock.mock.calls.map(
    ([payload]) => (payload as { userId: string }).userId,
  );

describe("announceEventJob.handler", () => {
  it("performs one notification job per opted-in member", async () => {
    await insertOptedInMember("u1");
    await insertOptedInMember("u2");
    const event = await insertEvent();

    await announceEventJob.handler({ eventId: event.id }, ctx);

    expect(performMock).toHaveBeenCalledTimes(2);
    expect(performMock).toHaveBeenCalledWith({
      eventId: event.id,
      userId: "u1",
    });
    expect(performMock).toHaveBeenCalledWith({
      eventId: event.id,
      userId: "u2",
    });
  });

  it("doesn't perform a job for members who haven't opted in", async () => {
    await db
      .insert(user)
      .values({ id: "u1", name: "u1", email: "u1@example.com" });
    const event = await insertEvent();

    await announceEventJob.handler({ eventId: event.id }, ctx);

    expect(performMock).not.toHaveBeenCalled();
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

    expect(performMock).not.toHaveBeenCalled();
  });

  it("doesn't re-fan-out when the trigger is delivered again after a full run", async () => {
    await insertOptedInMember("u1");
    const event = await insertEvent();

    await announceEventJob.handler({ eventId: event.id }, ctx);
    performMock.mockClear();
    await announceEventJob.handler({ eventId: event.id }, ctx);

    expect(performMock).not.toHaveBeenCalled();
  });

  it("on a failure, enqueues everyone else, and a redelivery enqueues only the member that failed (no duplicates)", async () => {
    for (const id of ["u1", "u2", "u3"]) await insertOptedInMember(id);
    const event = await insertEvent();
    performMock.mockImplementation(async (payload) => {
      if ((payload as { userId: string }).userId === "u2") {
        throw new Error("delivery failed");
      }
    });

    await expect(
      announceEventJob.handler({ eventId: event.id }, ctx),
    ).rejects.toThrow("Couldn't enqueue the announcement");
    // Everyone was tried.
    expect([...performed()].sort()).toEqual(["u1", "u2", "u3"]);

    performMock.mockReset().mockResolvedValue(undefined);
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

    expect(performMock).not.toHaveBeenCalled();
  });

  it("enqueues a large membership several at a time", async () => {
    for (let i = 1; i <= 60; i++) await insertOptedInMember(`m${i}`);
    const event = await insertEvent();
    let running = 0;
    let peak = 0;
    performMock.mockImplementation(async () => {
      running += 1;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, 2));
      running -= 1;
    });

    await announceEventJob.handler({ eventId: event.id }, ctx);

    expect(performMock).toHaveBeenCalledTimes(60);
    expect(peak).toBeGreaterThan(1);
  });
});
