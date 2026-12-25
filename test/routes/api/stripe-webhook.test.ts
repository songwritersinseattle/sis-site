import Stripe from "stripe";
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
import { eq } from "drizzle-orm";
import { action } from "~/routes/api/stripe-webhook";
import { sendRsvpConfirmedNotificationJob } from "~/jobs/sendRsvpConfirmedNotification";
import { env } from "~/lib/env";
import {
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  stubDbTransactions,
  db,
} from "~/test/db";
import {
  coupons,
  donations,
  eventCategories,
  events,
  registrationRequests,
  registrationTiers,
  registrations,
  payments,
  user,
} from "~/lib/db/schema";
import { sendWaitlistPromotionNotificationJob } from "~/jobs/sendWaitlistPromotionNotification";
import { runJobInline } from "~/test/runJobInline";
import { claimWork } from "~/lib/workClaims.server";
import { eventTimes } from "~/test/events";

runJobInline(sendWaitlistPromotionNotificationJob);

const {
  mockSendRsvpConfirmation,
  mockSendHostRsvpNotification,
  mockSendWaitlistPromotion,
  mockSendWaitlistPromotionPaymentNeeded,
  mockSendHostWaitlistPromotionNotification,
} = vi.hoisted(() => ({
  mockSendRsvpConfirmation: vi
    .fn<() => Promise<void>>()
    .mockResolvedValue(undefined),
  mockSendHostRsvpNotification: vi
    .fn<() => Promise<void>>()
    .mockResolvedValue(undefined),
  mockSendWaitlistPromotion: vi
    .fn<() => Promise<void>>()
    .mockResolvedValue(undefined),
  mockSendWaitlistPromotionPaymentNeeded: vi
    .fn<() => Promise<void>>()
    .mockResolvedValue(undefined),
  mockSendHostWaitlistPromotionNotification: vi
    .fn<() => Promise<void>>()
    .mockResolvedValue(undefined),
}));

// A failed payment can promote a waitlisted registrant (notifyPromotion,
// rsvpNotifications.server.ts), and a succeeded one sends the same
// RSVP-confirmed notifications a free-tier RSVP gets (notifyRsvpConfirmed) —
// both mocked so those paths don't attempt a real send through
// mail.server.ts's env-dependent transport.
vi.mock("~/lib/events/emails.server", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/lib/events/emails.server")>();
  return {
    ...actual,
    sendRsvpConfirmation: mockSendRsvpConfirmation,
    sendHostRsvpNotification: mockSendHostRsvpNotification,
    sendWaitlistPromotion: mockSendWaitlistPromotion,
    sendWaitlistPromotionPaymentNeeded: mockSendWaitlistPromotionPaymentNeeded,
    sendHostWaitlistPromotionNotification:
      mockSendHostWaitlistPromotionNotification,
  };
});

const TEST_SIGNING_SECRET = "whsec_test_dummy";
const signingStripe = new Stripe("sk_test_dummy");

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
const performConfirmation = vi.spyOn(
  sendRsvpConfirmedNotificationJob,
  "perform",
);
beforeEach(() => {
  performConfirmation.mockClear();
  env.STRIPE_SECRET_KEY = "sk_test_dummy";
  env.STRIPE_WEBHOOK_SECRET = "whsec_test_dummy";
  mockSendRsvpConfirmation.mockClear();
  mockSendHostRsvpNotification.mockClear();
  mockSendWaitlistPromotion.mockClear();
  mockSendWaitlistPromotionPaymentNeeded.mockClear();
  mockSendHostWaitlistPromotionNotification.mockClear();
});
afterEach(rollbackDb);

function makeRequest(
  body: object,
  secret: string | null = TEST_SIGNING_SECRET,
) {
  const payload = JSON.stringify(body);
  const headers: Record<string, string> = {};
  if (secret) {
    headers["stripe-signature"] =
      signingStripe.webhooks.generateTestHeaderString({ payload, secret });
  }
  return new Request("http://localhost/api/stripe-webhook", {
    method: "POST",
    headers,
    body: payload,
  });
}

function paymentIntentEvent(
  type: "payment_intent.succeeded" | "payment_intent.payment_failed",
  paymentIntentId: string,
  metadata: Record<string, string> = {},
) {
  return {
    id: `evt_${type}_${paymentIntentId}`,
    object: "event",
    type,
    data: {
      object: { id: paymentIntentId, object: "payment_intent", metadata },
    },
  };
}

function setupIntentSucceededEvent(
  registrationId: number,
  paymentMethodId: string,
  extraMetadata: Record<string, string> = {},
) {
  return {
    id: `evt_seti_${registrationId}`,
    object: "event",
    type: "setup_intent.succeeded",
    data: {
      object: {
        id: `seti_${registrationId}`,
        object: "setup_intent",
        payment_method: paymentMethodId,
        metadata: { registrationId: String(registrationId), ...extraMetadata },
      },
    },
  };
}

function setupIntentSucceededForRequestEvent(
  requestId: number,
  paymentMethodId: string,
  extraMetadata: Record<string, string> = {},
) {
  return {
    id: `evt_seti_req_${requestId}`,
    object: "event",
    type: "setup_intent.succeeded",
    data: {
      object: {
        id: `seti_req_${requestId}`,
        object: "setup_intent",
        payment_method: paymentMethodId,
        metadata: { requestId: String(requestId), ...extraMetadata },
      },
    },
  };
}

function chargeRefundedEvent(
  paymentIntentId: string,
  amount: number,
  amountRefunded: number,
) {
  return {
    id: `evt_refund_${paymentIntentId}`,
    object: "event",
    type: "charge.refunded",
    data: {
      object: {
        object: "charge",
        payment_intent: paymentIntentId,
        amount,
        amount_refunded: amountRefunded,
      },
    },
  };
}

async function seedAwaitingRegistrationWithPayment(paymentIntentId: string) {
  await db
    .insert(user)
    .values({ id: "u1", name: "u1", email: "u1@example.com" })
    .onConflictDoNothing();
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
    .values({
      eventId: event.id,
      tierId: tier.id,
      userId: "u1",
      status: "awaiting_payment",
    })
    .returning({ id: registrations.id });
  await db.insert(payments).values({
    registrationId: registration.id,
    stripePaymentIntentId: paymentIntentId,
    amount: 2000,
    currency: "usd",
    status: "pending",
  });
  return registration.id;
}

async function seedWaitlistedRegistration(userId = "u1") {
  await db
    .insert(user)
    .values({ id: userId, name: userId, email: `${userId}@example.com` })
    .onConflictDoNothing();
  const [category] = await db
    .insert(eventCategories)
    .values({ name: "Open Mic", slug: `open-mic-${userId}` })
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
    .values({
      eventId: event.id,
      tierId: tier.id,
      userId,
      status: "waitlisted",
    })
    .returning({ id: registrations.id });
  return registration.id;
}

async function seedPendingApplication(userId = "u1") {
  await db
    .insert(user)
    .values({ id: userId, name: userId, email: `${userId}@example.com` })
    .onConflictDoNothing();
  const [category] = await db
    .insert(eventCategories)
    .values({ name: "Showcase", slug: `showcase-${userId}` })
    .returning({ id: eventCategories.id });
  const [tier] = await db
    .insert(registrationTiers)
    .values({
      categoryId: category.id,
      name: "Performer",
      slug: "performer",
      requiresApproval: true,
    })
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
  const [request] = await db
    .insert(registrationRequests)
    .values({
      eventId: event.id,
      tierId: tier.id,
      userId,
      status: "pending",
      additionalInfo: { artistName: "Test Artist", email: "a@example.com" },
    })
    .returning({ id: registrationRequests.id });
  return request.id;
}

async function insertCoupon(code: string) {
  const [coupon] = await db
    .insert(coupons)
    .values({ code, discountType: "percent", discountValue: 10 })
    .returning();
  return coupon;
}

async function seedPendingDonation(paymentIntentId: string) {
  await db.insert(donations).values({
    stripePaymentIntentId: paymentIntentId,
    amount: 2500,
    currency: "usd",
    status: "pending",
    donorEmail: "donor@example.com",
  });
}

describe("api/stripe-webhook action", () => {
  it("accepts a signature made with any of the listed secrets", async () => {
    env.STRIPE_WEBHOOK_SECRET = `whsec_old, ${TEST_SIGNING_SECRET}`;
    for (const [id, secret] of [
      ["evt_old", "whsec_old"],
      ["evt_new", TEST_SIGNING_SECRET],
    ]) {
      const response = await action({
        request: makeRequest({ id, type: "ping" }, secret),
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      } as any);
      expect(response.status).toBe(200);
    }
  });

  it("handles an event once, however many times it is delivered", async () => {
    await seedAwaitingRegistrationWithPayment("pi_twice");
    const event = paymentIntentEvent("payment_intent.succeeded", "pi_twice");

    for (let delivery = 0; delivery < 2; delivery++) {
      const response = await action({
        request: makeRequest(event),
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      } as any);
      expect(response.status).toBe(200);
    }

    expect(performConfirmation).toHaveBeenCalledOnce();
  });

  it("asks for an event again while another delivery is still handling it", async () => {
    await claimWork("stripeWebhook", ["evt_busy"], {
      now: new Date(),
      leaseMs: 60_000,
    });
    const response = await action({
      request: makeRequest({ id: "evt_busy", type: "ping" }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    expect(response.status).toBe(409);
  });

  it("returns 400 when the signature header is missing", async () => {
    const response = await action({
      request: makeRequest({ type: "payment_intent.succeeded" }, null),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    expect(response.status).toBe(400);
  });

  it("returns 400 when the signature is invalid", async () => {
    const response = await action({
      request: makeRequest(
        { type: "payment_intent.succeeded" },
        "whsec_wrong_secret",
      ),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    expect(response.status).toBe(400);
  });

  it("returns 503 when webhooks aren't configured", async () => {
    env.STRIPE_WEBHOOK_SECRET = undefined;
    const response = await action({
      request: makeRequest({ type: "payment_intent.succeeded" }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    expect(response.status).toBe(503);
  });

  it("confirms an awaiting_payment registration and marks the payment succeeded", async () => {
    const registrationId =
      await seedAwaitingRegistrationWithPayment("pi_succeeds");

    const response = await action({
      request: makeRequest(
        paymentIntentEvent("payment_intent.succeeded", "pi_succeeds"),
      ),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    expect(response.status).toBe(200);

    const registration = await db.query.registrations.findFirst({
      where: eq(registrations.id, registrationId),
    });
    expect(registration?.status).toBe("confirmed");

    const payment = await db.query.payments.findFirst({
      where: eq(payments.stripePaymentIntentId, "pi_succeeds"),
    });
    expect(payment?.status).toBe("succeeded");

    // The attendee's own checkout request returned long before Stripe
    // actually captured the charge, so this webhook is the only place that
    // ever learns the checkout succeeded — it hands the RSVP-confirmed
    // notifications to a job (sendRsvpConfirmedNotification) instead of
    // sending them inline.
    expect(performConfirmation).toHaveBeenCalledTimes(1);
    expect(performConfirmation).toHaveBeenCalledWith({ registrationId });
    expect(mockSendRsvpConfirmation).not.toHaveBeenCalled();
  });

  it("enqueues the confirmation job again on a redelivered event, so a failed enqueue gets repaired", async () => {
    const registrationId =
      await seedAwaitingRegistrationWithPayment("pi_redelivered");
    const deliver = () =>
      action({
        request: makeRequest(
          paymentIntentEvent("payment_intent.succeeded", "pi_redelivered"),
        ),
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      } as any);

    // The first delivery confirms the registration but its enqueue fails, so
    // it answers with an error and Stripe redelivers.
    performConfirmation.mockRejectedValueOnce(new Error("SQS unavailable"));
    await expect(deliver()).rejects.toThrow("SQS unavailable");
    const registration = await db.query.registrations.findFirst({
      where: eq(registrations.id, registrationId),
    });
    expect(registration?.status).toBe("confirmed");

    const response = await deliver();

    expect(response.status).toBe(200);
    expect(performConfirmation).toHaveBeenCalledTimes(2);
    expect(performConfirmation).toHaveBeenLastCalledWith({ registrationId });
  });

  it("records the coupon from the PaymentIntent's metadata when it succeeds", async () => {
    const coupon = await insertCoupon("WEBHOOK10");
    const registrationId =
      await seedAwaitingRegistrationWithPayment("pi_succeeds_coupon");

    await action({
      request: makeRequest(
        paymentIntentEvent("payment_intent.succeeded", "pi_succeeds_coupon", {
          couponId: String(coupon.id),
          discountAmount: "200",
        }),
      ),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    const registration = await db.query.registrations.findFirst({
      where: eq(registrations.id, registrationId),
    });
    expect(registration).toMatchObject({
      status: "confirmed",
      couponId: coupon.id,
      discountAmount: 200,
    });
  });

  it("cancels an awaiting_payment registration and marks the payment failed", async () => {
    const registrationId =
      await seedAwaitingRegistrationWithPayment("pi_fails");

    await action({
      request: makeRequest(
        paymentIntentEvent("payment_intent.payment_failed", "pi_fails"),
      ),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    const registration = await db.query.registrations.findFirst({
      where: eq(registrations.id, registrationId),
    });
    expect(registration?.status).toBe("cancelled");

    const payment = await db.query.payments.findFirst({
      where: eq(payments.stripePaymentIntentId, "pi_fails"),
    });
    expect(payment?.status).toBe("failed");
    expect(performConfirmation).not.toHaveBeenCalled();
  });

  it("does not cancel an awaiting_payment hold created by an off-session promotion attempt", async () => {
    // reconcileWaitlist (#159) deliberately leaves this kind of hold
    // awaiting_payment on a decline, tagging its PaymentIntent's metadata
    // so this event — Stripe's async notification of the exact same
    // failure — doesn't immediately undo that decision. Discovered via
    // live testing against a real Stripe sandbox, not by reasoning alone.
    const registrationId =
      await seedAwaitingRegistrationWithPayment("pi_promotion_fails");

    await action({
      request: makeRequest(
        paymentIntentEvent(
          "payment_intent.payment_failed",
          "pi_promotion_fails",
          { promotionAttempt: "true" },
        ),
      ),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    const registration = await db.query.registrations.findFirst({
      where: eq(registrations.id, registrationId),
    });
    expect(registration?.status).toBe("awaiting_payment");

    const payment = await db.query.payments.findFirst({
      where: eq(payments.stripePaymentIntentId, "pi_promotion_fails"),
    });
    expect(payment?.status).toBe("failed");
  });

  it("promotes the next waitlisted registrant when a payment fails", async () => {
    const registrationId = await seedAwaitingRegistrationWithPayment(
      "pi_fails_with_waitlist",
    );
    const heldReg = await db.query.registrations.findFirst({
      where: eq(registrations.id, registrationId),
    });
    await db
      .insert(user)
      .values({ id: "u2", name: "u2", email: "u2@example.com" });
    const [waitlisted] = await db
      .insert(registrations)
      .values({
        eventId: heldReg!.eventId,
        tierId: heldReg!.tierId,
        userId: "u2",
        status: "waitlisted",
      })
      .returning({ id: registrations.id });

    await action({
      request: makeRequest(
        paymentIntentEvent(
          "payment_intent.payment_failed",
          "pi_fails_with_waitlist",
        ),
      ),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    const promoted = await db.query.registrations.findFirst({
      where: eq(registrations.id, waitlisted.id),
    });
    expect(promoted?.status).toBe("confirmed");
  });

  it("does not touch a registration that's no longer awaiting_payment", async () => {
    const registrationId = await seedAwaitingRegistrationWithPayment(
      "pi_already_confirmed",
    );
    await db
      .update(registrations)
      .set({ status: "confirmed" })
      .where(eq(registrations.id, registrationId));

    // A late/duplicate payment_intent.payment_failed shouldn't cancel a
    // registration that's already confirmed by some other path.
    await action({
      request: makeRequest(
        paymentIntentEvent(
          "payment_intent.payment_failed",
          "pi_already_confirmed",
        ),
      ),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    const registration = await db.query.registrations.findFirst({
      where: eq(registrations.id, registrationId),
    });
    expect(registration?.status).toBe("confirmed");
  });

  it("marks a donation succeeded without touching any registration (#129)", async () => {
    await seedPendingDonation("pi_donation_succeeds");

    const response = await action({
      request: makeRequest(
        paymentIntentEvent("payment_intent.succeeded", "pi_donation_succeeds", {
          donation: "true",
        }),
      ),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    expect(response.status).toBe(200);

    const donation = await db.query.donations.findFirst({
      where: eq(donations.stripePaymentIntentId, "pi_donation_succeeds"),
    });
    expect(donation?.status).toBe("succeeded");
  });

  it("marks a donation failed (#129)", async () => {
    await seedPendingDonation("pi_donation_fails");

    await action({
      request: makeRequest(
        paymentIntentEvent(
          "payment_intent.payment_failed",
          "pi_donation_fails",
          {
            donation: "true",
          },
        ),
      ),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    const donation = await db.query.donations.findFirst({
      where: eq(donations.stripePaymentIntentId, "pi_donation_fails"),
    });
    expect(donation?.status).toBe("failed");
  });

  it("records the payment method from a successful waitlist card setup", async () => {
    const registrationId = await seedWaitlistedRegistration();

    await action({
      request: makeRequest(
        setupIntentSucceededEvent(registrationId, "pm_test_1"),
      ),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    const registration = await db.query.registrations.findFirst({
      where: eq(registrations.id, registrationId),
    });
    expect(registration?.stripePaymentMethodId).toBe("pm_test_1");
    expect(registration?.status).toBe("waitlisted");
  });

  it("records the coupon from the SetupIntent's metadata for a waitlist card setup", async () => {
    const coupon = await insertCoupon("SETUP10");
    const registrationId = await seedWaitlistedRegistration();

    await action({
      request: makeRequest(
        setupIntentSucceededEvent(registrationId, "pm_test_coupon", {
          couponId: String(coupon.id),
          discountAmount: "150",
        }),
      ),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    const registration = await db.query.registrations.findFirst({
      where: eq(registrations.id, registrationId),
    });
    expect(registration).toMatchObject({
      couponId: coupon.id,
      discountAmount: 150,
    });
  });

  it("does not record a payment method for a registration that's no longer waitlisted", async () => {
    const registrationId = await seedWaitlistedRegistration();
    await db
      .update(registrations)
      .set({ status: "cancelled" })
      .where(eq(registrations.id, registrationId));

    await action({
      request: makeRequest(
        setupIntentSucceededEvent(registrationId, "pm_test_2"),
      ),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    const registration = await db.query.registrations.findFirst({
      where: eq(registrations.id, registrationId),
    });
    expect(registration?.stripePaymentMethodId).toBeNull();
  });

  it("records the payment method from a successful application card setup", async () => {
    const requestId = await seedPendingApplication();

    await action({
      request: makeRequest(
        setupIntentSucceededForRequestEvent(requestId, "pm_test_app_1"),
      ),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    const request = await db.query.registrationRequests.findFirst({
      where: eq(registrationRequests.id, requestId),
    });
    expect(request?.stripePaymentMethodId).toBe("pm_test_app_1");
    expect(request?.status).toBe("pending");
  });

  it("records the coupon from the SetupIntent's metadata for an application card setup", async () => {
    const coupon = await insertCoupon("APPSETUP10");
    const requestId = await seedPendingApplication();

    await action({
      request: makeRequest(
        setupIntentSucceededForRequestEvent(requestId, "pm_test_app_coupon", {
          couponId: String(coupon.id),
          discountAmount: "300",
        }),
      ),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    const request = await db.query.registrationRequests.findFirst({
      where: eq(registrationRequests.id, requestId),
    });
    expect(request).toMatchObject({
      couponId: coupon.id,
      discountAmount: 300,
    });
  });

  it("does not record a payment method for a request that's no longer pending", async () => {
    const requestId = await seedPendingApplication();
    await db
      .update(registrationRequests)
      .set({ status: "withdrawn" })
      .where(eq(registrationRequests.id, requestId));

    await action({
      request: makeRequest(
        setupIntentSucceededForRequestEvent(requestId, "pm_test_app_2"),
      ),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    const request = await db.query.registrationRequests.findFirst({
      where: eq(registrationRequests.id, requestId),
    });
    expect(request?.stripePaymentMethodId).toBeNull();
  });

  it("records a partial refund", async () => {
    await seedAwaitingRegistrationWithPayment("pi_partial_refund");

    await action({
      request: makeRequest(chargeRefundedEvent("pi_partial_refund", 2000, 500)),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    const payment = await db.query.payments.findFirst({
      where: eq(payments.stripePaymentIntentId, "pi_partial_refund"),
    });
    expect(payment?.status).toBe("partially_refunded");
    expect(payment?.refundedAmount).toBe(500);
  });

  it("is idempotent across retried refund webhooks", async () => {
    await seedAwaitingRegistrationWithPayment("pi_full_refund");

    const request = () =>
      makeRequest(chargeRefundedEvent("pi_full_refund", 2000, 2000));

    await action({ request: request() } as never);
    // Stripe retries webhook delivery — processing the same cumulative
    // amount_refunded twice must not double-count it.
    await action({ request: request() } as never);

    const payment = await db.query.payments.findFirst({
      where: eq(payments.stripePaymentIntentId, "pi_full_refund"),
    });
    expect(payment?.status).toBe("refunded");
    expect(payment?.refundedAmount).toBe(2000);
  });
});
