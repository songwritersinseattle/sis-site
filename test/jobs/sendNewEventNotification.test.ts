import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";
import {
  eventCategories,
  eventHosts,
  events,
  notificationOverrides,
  user,
} from "~/lib/db/schema";
import { sendNewEventNotificationJob } from "~/jobs/sendNewEventNotification";
import { eventTimes } from "~/test/events";
import { insertAttachment } from "~/test/attachments";
import { fileStore } from "~/test/storage";
import { mockSendMail } from "~/test/mailTransport";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

function fakeMailTransport() {
  return {
    sendMail: mockSendMail(),
  };
}

async function insertEventAndMember(
  eventOverrides: Partial<typeof events.$inferInsert> = {},
  { optedIn = true }: { optedIn?: boolean } = {},
) {
  await db
    .insert(user)
    .values({ id: "u1", name: "Alice", email: "alice@example.com" });
  // newEvent defaults to off, so an opted-in member always has an
  // explicit enabled row (~/lib/notifications.server only stores a row
  // when the choice diverges from defaultEnabled).
  if (optedIn) {
    await db.insert(notificationOverrides).values({
      userId: "u1",
      notificationType: "newEvent",
      enabled: true,
    });
  }
  const [category] = await db
    .insert(eventCategories)
    .values({ name: "Open Mic", slug: "open-mic" })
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
      // A notification only ever goes out for an event that was already
      // announced (which requires it to be public) — defaults to public
      // rather than relying on the events table's own default (hidden,
      // #296 follow-up).
      isPublic: true,
      ...eventOverrides,
    })
    .returning();
  return { event, userId: "u1" };
}

describe("sendNewEventNotificationJob.handler", () => {
  it("emails the member about the event", async () => {
    const { event, userId } = await insertEventAndMember();
    const mailTransport = fakeMailTransport();

    await sendNewEventNotificationJob.handler(
      { eventId: event.id, userId },
      { db, mailTransport, listmonk: null },
    );

    expect(mailTransport.sendMail).toHaveBeenCalledTimes(1);
    const [mail] = mailTransport.sendMail.mock.calls[0];
    expect(mail.to).toBe("alice@example.com");
    expect(mail.subject).toContain("Test Event");
  });

  it("includes location, hosts, and a description excerpt when the event has them", async () => {
    const { event, userId } = await insertEventAndMember({
      description:
        "Come sing your heart out at our monthly open mic night in the U District.",
      location: {
        type: "Feature",
        geometry: { type: "Point", coordinates: [-122.3, 47.6] },
        properties: { name: "The Blue Moon Tavern" },
      },
    });
    await db.insert(user).values({
      id: "host1",
      name: "Jordan Host",
      email: "jordan@example.com",
    });
    await db.insert(eventHosts).values({ eventId: event.id, userId: "host1" });
    const mailTransport = fakeMailTransport();

    await sendNewEventNotificationJob.handler(
      { eventId: event.id, userId },
      { db, mailTransport, listmonk: null },
    );

    const [mail] = mailTransport.sendMail.mock.calls[0];
    expect(mail.text).toContain("The Blue Moon Tavern");
    expect(mail.text).toContain("Host: Jordan Host");
    expect(mail.text).toContain("Come sing your heart out");
  });

  it("omits location, hosts, and description lines when the event has none", async () => {
    const { event, userId } = await insertEventAndMember();
    const mailTransport = fakeMailTransport();

    await sendNewEventNotificationJob.handler(
      { eventId: event.id, userId },
      { db, mailTransport, listmonk: null },
    );

    const [mail] = mailTransport.sendMail.mock.calls[0];
    expect(mail.text).not.toContain("Location:");
    expect(mail.text).not.toContain("Host");
  });

  it("includes the event's banner image when it has one (#264)", async () => {
    const { event, userId } = await insertEventAndMember();
    const banner = await insertAttachment({
      recordType: "event",
      recordId: event.id,
      name: "banner",
      createdById: userId,
    });
    const mailTransport = fakeMailTransport();

    await sendNewEventNotificationJob.handler(
      { eventId: event.id, userId },
      { db, mailTransport, listmonk: null },
    );

    const [mail] = mailTransport.sendMail.mock.calls[0];
    expect(mail.html).toContain(fileStore.url(banner.blob.key));
  });

  it("no-ops when the member has since opted out", async () => {
    const { event, userId } = await insertEventAndMember(
      {},
      { optedIn: false },
    );
    const mailTransport = fakeMailTransport();

    await sendNewEventNotificationJob.handler(
      { eventId: event.id, userId },
      { db, mailTransport, listmonk: null },
    );

    expect(mailTransport.sendMail).not.toHaveBeenCalled();
  });

  it("no-ops when the event is no longer public", async () => {
    const { event, userId } = await insertEventAndMember({ isPublic: false });
    const mailTransport = fakeMailTransport();

    await sendNewEventNotificationJob.handler(
      { eventId: event.id, userId },
      { db, mailTransport, listmonk: null },
    );

    expect(mailTransport.sendMail).not.toHaveBeenCalled();
  });

  it("no-ops when the event has been cancelled", async () => {
    const { event, userId } = await insertEventAndMember({
      status: "cancelled",
    });
    const mailTransport = fakeMailTransport();

    await sendNewEventNotificationJob.handler(
      { eventId: event.id, userId },
      { db, mailTransport, listmonk: null },
    );

    expect(mailTransport.sendMail).not.toHaveBeenCalled();
  });

  it("no-ops when the event no longer exists", async () => {
    await db
      .insert(user)
      .values({ id: "u1", name: "Alice", email: "alice@example.com" });
    const mailTransport = fakeMailTransport();

    await sendNewEventNotificationJob.handler(
      { eventId: 999999, userId: "u1" },
      { db, mailTransport, listmonk: null },
    );

    expect(mailTransport.sendMail).not.toHaveBeenCalled();
  });

  it("no-ops when the member no longer exists", async () => {
    const [category] = await db
      .insert(eventCategories)
      .values({ name: "Open Mic", slug: "open-mic-2" })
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
      })
      .returning();
    const mailTransport = fakeMailTransport();

    await sendNewEventNotificationJob.handler(
      { eventId: event.id, userId: "no-such-user" },
      { db, mailTransport, listmonk: null },
    );

    expect(mailTransport.sendMail).not.toHaveBeenCalled();
  });
});
