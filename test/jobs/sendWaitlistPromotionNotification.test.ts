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
import { mailTransport, sentMail, sentSubjects, textOf } from "~/test/mail";
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";
import {
  eventCategories,
  events,
  registrationTiers,
  payments,
  registrations,
  user,
} from "~/lib/db/schema";

import { sendWaitlistPromotionNotificationJob } from "~/jobs/sendWaitlistPromotionNotification";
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

async function insertRegistration(
  status: "confirmed" | "awaiting_payment" | "cancelled",
) {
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

describe("sendWaitlistPromotionNotification job", () => {
  it("emails a confirmed promotion with the amount charged", async () => {
    const registrationId = await insertRegistration("confirmed");
    await db.insert(payments).values({
      registrationId,
      stripePaymentIntentId: "pi_promoted",
      amount: 1500,
      currency: "usd",
      status: "succeeded",
    });

    await sendWaitlistPromotionNotificationJob.handler({ registrationId }, ctx);

    expect(sentSubjects()).toEqual([
      "alice@example.com: You're off the waitlist: Test Event",
    ]);
    expect(textOf(sentMail[0])).toContain(
      "We charged your card on file $15.00",
    );
  });

  it("emails a free promotion without a charge", async () => {
    const registrationId = await insertRegistration("confirmed");

    await sendWaitlistPromotionNotificationJob.handler({ registrationId }, ctx);

    expect(sentSubjects()).toEqual([
      "alice@example.com: You're off the waitlist: Test Event",
    ]);
    expect(textOf(sentMail[0])).not.toContain("We charged");
  });

  it("asks a promoted attendee whose card needs help to finish paying", async () => {
    const registrationId = await insertRegistration("awaiting_payment");

    await sendWaitlistPromotionNotificationJob.handler({ registrationId }, ctx);

    expect(sentSubjects()).toEqual([
      "alice@example.com: Action needed to keep your spot: Test Event",
    ]);
  });

  it("does nothing for a registration that has moved on", async () => {
    const registrationId = await insertRegistration("cancelled");

    await sendWaitlistPromotionNotificationJob.handler({ registrationId }, ctx);
    await sendWaitlistPromotionNotificationJob.handler(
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
      sendWaitlistPromotionNotificationJob.handler({ registrationId }, ctx),
    ).rejects.toThrow("SES down");
    send.mockRestore();
  });
});
