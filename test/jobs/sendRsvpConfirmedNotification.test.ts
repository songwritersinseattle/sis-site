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
import { mailTransport, sentMail, sentSubjects } from "~/test/mail";
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";
import {
  eventCategories,
  events,
  registrationTiers,
  registrations,
  user,
} from "~/lib/db/schema";

import { sendRsvpConfirmedNotificationJob } from "~/jobs/sendRsvpConfirmedNotification";
import { eventTimes } from "~/test/events";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

const ctx = {
  db,
  mailTransport,
  listmonk: null,
};

async function insertRegistration(status: "confirmed" | "awaiting_payment") {
  await db
    .insert(user)
    .values({ id: "u1", name: "Alice", email: "alice@example.com" });
  const [category] = await db
    .insert(eventCategories)
    .values({ name: "Open Mic", slug: "open-mic" })
    .returning({ id: eventCategories.id });
  const [tier] = await db
    .insert(registrationTiers)
    .values({ categoryId: category.id, name: "Attendee", slug: "attendee" })
    .returning({ id: registrationTiers.id });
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
    .returning({ id: events.id });
  const [registration] = await db
    .insert(registrations)
    .values({ eventId: event.id, tierId: tier.id, userId: "u1", status })
    .returning({ id: registrations.id });
  return registration.id;
}

describe("sendRsvpConfirmedNotification job", () => {
  it("emails the attendee for a confirmed registration", async () => {
    const registrationId = await insertRegistration("confirmed");

    await sendRsvpConfirmedNotificationJob.handler({ registrationId }, ctx);

    expect(sentSubjects()).toEqual([
      "alice@example.com: RSVP confirmed: Test Event",
    ]);
  });

  it("does nothing for a registration that is not confirmed", async () => {
    const registrationId = await insertRegistration("awaiting_payment");

    await sendRsvpConfirmedNotificationJob.handler({ registrationId }, ctx);

    expect(sentMail).toEqual([]);
  });

  it("does nothing for a registration that no longer exists", async () => {
    await sendRsvpConfirmedNotificationJob.handler(
      { registrationId: 999999 },
      ctx,
    );

    expect(sentMail).toEqual([]);
  });

  it("throws when the attendee's email fails, so the queue retries it", async () => {
    const registrationId = await insertRegistration("confirmed");
    const send = vi
      .spyOn(mailTransport, "sendMail")
      .mockRejectedValueOnce(new Error("SES down"));

    await expect(
      sendRsvpConfirmedNotificationJob.handler({ registrationId }, ctx),
    ).rejects.toThrow("SES down");
    send.mockRestore();
  });
});
