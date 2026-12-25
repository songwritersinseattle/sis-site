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
import { readDbContext } from "~/lib/db-context";
import { eq } from "drizzle-orm";
import { action } from "~/routes/api/checkout-coupon";
import {
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  stubDbTransactions,
  db,
} from "~/test/db";
import { userContext } from "~/lib/auth-context";
import {
  coupons,
  eventCategories,
  events,
  eventTierSettings,
  payments,
  registrationTiers,
  registrations,
  user,
} from "~/lib/db/schema";
import { eventTimes } from "~/test/events";

const { mockSendRsvpConfirmation, mockSendHostRsvpNotification } = vi.hoisted(
  () => ({
    mockSendRsvpConfirmation: vi
      .fn<() => Promise<void>>()
      .mockResolvedValue(undefined),
    mockSendHostRsvpNotification: vi
      .fn<() => Promise<void>>()
      .mockResolvedValue(undefined),
  }),
);
vi.mock("~/lib/events/emails.server", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/lib/events/emails.server")>();
  return {
    ...actual,
    sendRsvpConfirmation: mockSendRsvpConfirmation,
    sendHostRsvpNotification: mockSendHostRsvpNotification,
  };
});

const updatePaymentIntent = vi.fn<
  () => Promise<{ id: string; status: string }>
>(async () => ({ id: "pi_test", status: "requires_payment_method" }));
const cancelPaymentIntent = vi.fn<() => Promise<object>>(async () => ({}));
vi.mock("~/lib/stripe.server", () => ({
  getStripeClient: () => ({
    paymentIntents: {
      update: updatePaymentIntent,
      cancel: cancelPaymentIntent,
    },
  }),
}));

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
beforeEach(() => {
  mockSendRsvpConfirmation.mockClear();
  mockSendHostRsvpNotification.mockClear();
  updatePaymentIntent.mockClear();
  cancelPaymentIntent.mockClear();
});
afterEach(rollbackDb);

function makeArgs(userId: string | null, body: object) {
  const context = new Map();
  context.set(readDbContext, db);
  context.set(userContext, userId ? { id: userId, roles: [] } : null);
  return {
    request: new Request("http://localhost/api/checkout-coupon", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    params: {},
    context,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

async function seedAwaitingRegistration(opts: {
  userId?: string;
  price?: number;
  paymentIntentId?: string;
}) {
  const userId = opts.userId ?? "u1";
  await db
    .insert(user)
    .values({ id: userId, name: userId, email: `${userId}@example.com` })
    .onConflictDoNothing();
  const [category] = await db
    .insert(eventCategories)
    .values({ name: "Open Mic", slug: `open-mic-${Math.random()}` })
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
  await db.insert(eventTierSettings).values({
    eventId: event.id,
    tierId: tier.id,
    price: opts.price ?? 1000,
  });
  const [registration] = await db
    .insert(registrations)
    .values({
      eventId: event.id,
      tierId: tier.id,
      userId,
      status: "awaiting_payment",
    })
    .returning({ id: registrations.id });
  await db.insert(payments).values({
    registrationId: registration.id,
    stripePaymentIntentId: opts.paymentIntentId ?? "pi_test",
    amount: opts.price ?? 1000,
    currency: "usd",
    status: "pending",
  });
  return registration.id;
}

async function insertCoupon(opts: {
  code: string;
  discountType: "percent" | "fixed_cents";
  discountValue: number;
  maxRedemptions?: number | null;
}) {
  const [coupon] = await db
    .insert(coupons)
    .values({
      code: opts.code,
      discountType: opts.discountType,
      discountValue: opts.discountValue,
      maxRedemptions: opts.maxRedemptions ?? null,
    })
    .returning();
  return coupon;
}

describe("api/checkout-coupon action", () => {
  it("returns 401 for a signed-out visitor", async () => {
    const response = await action(makeArgs(null, { registrationId: 1 }));
    expect(response.status).toBe(401);
  });

  it("updates the PaymentIntent amount and metadata for a percent-off coupon", async () => {
    const coupon = await insertCoupon({
      code: "TEST20",
      discountType: "percent",
      discountValue: 20,
    });
    const registrationId = await seedAwaitingRegistration({ price: 1000 });

    const response = await action(
      makeArgs("u1", { registrationId, couponCode: "test20" }),
    );
    const json = await response.json();

    expect(json).toEqual({
      ok: true,
      needsPayment: true,
      amount: 800,
      discountAmount: 200,
    });
    expect(updatePaymentIntent).toHaveBeenCalledWith(
      "pi_test",
      expect.objectContaining({
        amount: 800,
        metadata: expect.objectContaining({
          couponId: String(coupon.id),
          discountAmount: "200",
        }),
      }),
    );
    const payment = await db.query.payments.findFirst({
      where: eq(payments.registrationId, registrationId),
    });
    expect(payment?.amount).toBe(800);
  });

  it("cancels the PaymentIntent and confirms the registration for a 100%-off coupon", async () => {
    const coupon = await insertCoupon({
      code: "FREE100",
      discountType: "percent",
      discountValue: 100,
    });
    const registrationId = await seedAwaitingRegistration({ price: 1000 });

    const response = await action(
      makeArgs("u1", { registrationId, couponCode: "FREE100" }),
    );
    const json = await response.json();

    expect(json).toEqual({ ok: true, needsPayment: false });
    expect(cancelPaymentIntent).toHaveBeenCalledWith("pi_test");

    const registration = await db.query.registrations.findFirst({
      where: eq(registrations.id, registrationId),
    });
    expect(registration).toMatchObject({
      status: "confirmed",
      couponId: coupon.id,
      discountAmount: 1000,
    });
    const payment = await db.query.payments.findFirst({
      where: eq(payments.registrationId, registrationId),
    });
    expect(payment).toBeUndefined();
    expect(mockSendRsvpConfirmation).toHaveBeenCalledTimes(1);
  });

  it("returns an error for an invalid coupon code without touching Stripe or the DB", async () => {
    const registrationId = await seedAwaitingRegistration({ price: 1000 });

    const response = await action(
      makeArgs("u1", { registrationId, couponCode: "NOPE" }),
    );
    const json = await response.json();

    expect(json).toEqual({ error: "This coupon code isn't valid" });
    expect(updatePaymentIntent).not.toHaveBeenCalled();
    expect(cancelPaymentIntent).not.toHaveBeenCalled();
    const payment = await db.query.payments.findFirst({
      where: eq(payments.registrationId, registrationId),
    });
    expect(payment?.amount).toBe(1000);
  });

  it("returns an error once a maxRedemptions coupon is exhausted", async () => {
    const coupon = await insertCoupon({
      code: "LIMIT1",
      discountType: "percent",
      discountValue: 10,
      maxRedemptions: 1,
    });
    // A prior redemption, regardless of its status — lifetime cap.
    const otherRegistrationId = await seedAwaitingRegistration({
      userId: "u2",
      paymentIntentId: "pi_other",
    });
    await db
      .update(registrations)
      .set({ couponId: coupon.id, discountAmount: 100, status: "cancelled" })
      .where(eq(registrations.id, otherRegistrationId));

    const registrationId = await seedAwaitingRegistration({ price: 1000 });
    const response = await action(
      makeArgs("u1", { registrationId, couponCode: "LIMIT1" }),
    );
    const json = await response.json();

    expect(json).toEqual({
      error: "This coupon code has already been fully redeemed",
    });
  });

  it("resets the PaymentIntent to full price when the coupon code is cleared", async () => {
    const registrationId = await seedAwaitingRegistration({ price: 1000 });
    await db
      .update(payments)
      .set({ amount: 800 })
      .where(eq(payments.registrationId, registrationId));

    const response = await action(
      makeArgs("u1", { registrationId, couponCode: "" }),
    );
    const json = await response.json();

    expect(json).toEqual({
      ok: true,
      needsPayment: true,
      amount: 1000,
      discountAmount: null,
    });
    expect(updatePaymentIntent).toHaveBeenCalledWith(
      "pi_test",
      expect.objectContaining({ amount: 1000 }),
    );
    const payment = await db.query.payments.findFirst({
      where: eq(payments.registrationId, registrationId),
    });
    expect(payment?.amount).toBe(1000);
  });

  it("returns 404 for another user's registration", async () => {
    const registrationId = await seedAwaitingRegistration({ userId: "u1" });

    const response = await action(
      makeArgs("u2", { registrationId, couponCode: "" }),
    );
    expect(response.status).toBe(404);
  });
});
