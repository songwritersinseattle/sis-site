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
  registrationTiers,
  payments,
  registrations,
  user,
} from "~/lib/db/schema";

const { mockSendPromotion, mockSendPaymentNeeded } = vi.hoisted(() => ({
  mockSendPromotion: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
  mockSendPaymentNeeded: vi
    .fn<() => Promise<void>>()
    .mockResolvedValue(undefined),
}));

// The job's notifications go through emails.server.ts's env-dependent mail
// transport — mocked so this file doesn't need real env vars to import it.
vi.mock("~/lib/events/emails.server", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/lib/events/emails.server")>();
  return {
    ...actual,
    sendWaitlistPromotion: mockSendPromotion,
    sendWaitlistPromotionPaymentNeeded: mockSendPaymentNeeded,
  };
});

import { sendWaitlistPromotionNotificationJob } from "~/jobs/sendWaitlistPromotionNotification";
import { eventTimes } from "~/test/events";
import { mockSendMail } from "~/test/mailTransport";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
beforeEach(() => {
  mockSendPromotion.mockReset().mockResolvedValue(undefined);
  mockSendPaymentNeeded.mockReset().mockResolvedValue(undefined);
});
afterEach(rollbackDb);

const ctx = {
  db,
  mailTransport: {
    sendMail: mockSendMail(),
  },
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

    expect(mockSendPromotion).toHaveBeenCalledTimes(1);
    expect(mockSendPromotion).toHaveBeenCalledWith(
      expect.objectContaining({ email: "alice@example.com" }),
      expect.anything(),
      null,
      1500,
    );
    expect(mockSendPaymentNeeded).not.toHaveBeenCalled();
  });

  it("emails a free promotion without a charge", async () => {
    const registrationId = await insertRegistration("confirmed");

    await sendWaitlistPromotionNotificationJob.handler({ registrationId }, ctx);

    expect(mockSendPromotion).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      null,
      null,
    );
  });

  it("asks a promoted attendee whose card needs help to finish paying", async () => {
    const registrationId = await insertRegistration("awaiting_payment");

    await sendWaitlistPromotionNotificationJob.handler({ registrationId }, ctx);

    expect(mockSendPaymentNeeded).toHaveBeenCalledTimes(1);
    expect(mockSendPromotion).not.toHaveBeenCalled();
  });

  it("does nothing for a registration that has moved on", async () => {
    const registrationId = await insertRegistration("cancelled");

    await sendWaitlistPromotionNotificationJob.handler({ registrationId }, ctx);
    await sendWaitlistPromotionNotificationJob.handler(
      { registrationId: 999999 },
      ctx,
    );

    expect(mockSendPromotion).not.toHaveBeenCalled();
    expect(mockSendPaymentNeeded).not.toHaveBeenCalled();
  });

  it("throws when the attendee's email fails, so the queue retries it", async () => {
    const registrationId = await insertRegistration("confirmed");
    mockSendPromotion.mockRejectedValueOnce(new Error("SES down"));

    await expect(
      sendWaitlistPromotionNotificationJob.handler({ registrationId }, ctx),
    ).rejects.toThrow("SES down");
  });
});
