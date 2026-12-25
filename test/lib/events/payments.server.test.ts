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
import Stripe from "stripe";
import {
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  stubDbTransactions,
  db,
  insertTestUser,
} from "~/test/db";
import {
  getReceiptUrlForPayment,
  getUserPaymentsWithEvents,
  refundRegistrationPayment,
} from "~/lib/events/payments.server";
import {
  eventCategories,
  events,
  payments,
  registrationTiers,
  registrations,
  user,
} from "~/lib/db/schema";
import { eventTimes } from "~/test/events";
import { defineAbilitiesFor } from "~/lib/abilities";

// What a signed-in member with no special roles may do, as the code under test
// is handed it by the route.
const memberAbility = (id: string) => defineAbilitiesFor({ id, roles: [] });

const retrievePaymentIntent = vi.fn<
  () => Promise<{ latest_charge: Stripe.Charge | null }>
>(async () => ({
  latest_charge: {
    receipt_url: "https://pay.stripe.com/receipts/test",
  } as Stripe.Charge,
}));
vi.mock("~/lib/stripe.server", () => ({
  getStripeClient: () => ({
    paymentIntents: { retrieve: retrievePaymentIntent },
  }),
}));

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
beforeEach(() => retrievePaymentIntent.mockClear());
afterEach(rollbackDb);

async function insertUser(id = "u1") {
  await db
    .insert(user)
    .values({ id, name: "Alice", email: `${id}@example.com` });
  return id;
}

let categoryCounter = 0;

async function insertRegistration(userId: string | null = null) {
  const slug = `open-mic-${++categoryCounter}`;
  const [category] = await db
    .insert(eventCategories)
    .values({ name: "Open Mic", slug })
    .returning({ id: eventCategories.id });
  const [tier] = await db
    .insert(registrationTiers)
    .values({ categoryId: category.id, name: "Attendee", slug: "attendee" })
    .returning({ id: registrationTiers.id });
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
      title: "Standalone Event",
    })
    .returning({ id: events.id });
  const [registration] = await db
    .insert(registrations)
    .values({
      eventId: event.id,
      tierId: tier.id,
      userId: userId ?? (await insertTestUser()),
      status: "confirmed",
    })
    .returning({ id: registrations.id });
  return registration.id;
}

async function insertPayment(
  registrationId: number,
  overrides: Partial<typeof payments.$inferInsert> = {},
) {
  const [payment] = await db
    .insert(payments)
    .values({
      registrationId,
      stripePaymentIntentId: "pi_test_1",
      amount: 1000,
      status: "succeeded",
      ...overrides,
    })
    .returning({ id: payments.id });
  return payment.id;
}

function stubRefunder() {
  const create = vi.fn<() => Promise<Stripe.Refund>>(
    async () => ({ id: "re_test_1" }) as Stripe.Refund,
  );
  return { getStripe: () => ({ refunds: { create } }), create };
}

describe("refundRegistrationPayment", () => {
  it("is a no-op when the registration has no payment", async () => {
    const registrationId = await insertRegistration();
    const { getStripe, create } = stubRefunder();

    await refundRegistrationPayment(registrationId, db, getStripe);

    expect(create).not.toHaveBeenCalled();
  });

  it("is a no-op for a payment that never captured money", async () => {
    const registrationId = await insertRegistration();
    await insertPayment(registrationId, { status: "pending" });
    const { getStripe, create } = stubRefunder();

    await refundRegistrationPayment(registrationId, db, getStripe);

    expect(create).not.toHaveBeenCalled();
  });

  it("is a no-op for a payment an organizer recorded by hand (#369)", async () => {
    const registrationId = await insertRegistration();
    await insertPayment(registrationId, {
      method: "cash",
      stripePaymentIntentId: null,
    });
    const { getStripe, create } = stubRefunder();

    await refundRegistrationPayment(registrationId, db, getStripe);

    expect(create).not.toHaveBeenCalled();
  });

  it("is a no-op for an already fully refunded payment", async () => {
    const registrationId = await insertRegistration();
    await insertPayment(registrationId, {
      status: "refunded",
      refundedAmount: 1000,
    });
    const { getStripe, create } = stubRefunder();

    await refundRegistrationPayment(registrationId, db, getStripe);

    expect(create).not.toHaveBeenCalled();
  });

  it("refunds the full amount of a succeeded payment and records the refund id", async () => {
    const registrationId = await insertRegistration();
    await insertPayment(registrationId);
    const { getStripe, create } = stubRefunder();

    await refundRegistrationPayment(registrationId, db, getStripe);

    expect(create).toHaveBeenCalledWith({
      payment_intent: "pi_test_1",
      amount: 1000,
    });
    const payment = await db.query.payments.findFirst({
      where: eq(payments.registrationId, registrationId),
    });
    expect(payment?.stripeRefundId).toBe("re_test_1");
  });

  it("refunds only the remaining amount of a partially refunded payment", async () => {
    const registrationId = await insertRegistration();
    await insertPayment(registrationId, {
      status: "partially_refunded",
      refundedAmount: 400,
    });
    const { getStripe, create } = stubRefunder();

    await refundRegistrationPayment(registrationId, db, getStripe);

    expect(create).toHaveBeenCalledWith({
      payment_intent: "pi_test_1",
      amount: 600,
    });
  });
});

describe("getUserPaymentsWithEvents", () => {
  it("returns the user's own payments, newest first", async () => {
    const userId = await insertUser();
    const registrationId1 = await insertRegistration(userId);
    await insertPayment(registrationId1, {
      stripePaymentIntentId: "pi_test_1",
      amount: 1000,
      createdAt: new Date("2026-01-01T00:00:00Z"),
    });
    const registrationId2 = await insertRegistration(userId);
    await insertPayment(registrationId2, {
      stripePaymentIntentId: "pi_test_2",
      amount: 2000,
      createdAt: new Date("2026-02-01T00:00:00Z"),
    });

    const result = await getUserPaymentsWithEvents(userId);

    expect(result.map((p) => p.amount)).toEqual([2000, 1000]);
    expect(result[0]).toMatchObject({
      title: "Standalone Event",
      tierName: "Attendee",
      status: "succeeded",
    });
  });

  it("excludes another user's payments", async () => {
    const userId = await insertUser("u1");
    const otherUserId = await insertUser("u2");
    const registrationId = await insertRegistration(otherUserId);
    await insertPayment(registrationId);

    const result = await getUserPaymentsWithEvents(userId);

    expect(result).toEqual([]);
  });
});

describe("getReceiptUrlForPayment for manual payments", () => {
  it("has no receipt to link to", async () => {
    const userId = await insertUser("u1");
    const registrationId = await insertRegistration(userId);
    const paymentId = await insertPayment(registrationId, {
      method: "cash",
      stripePaymentIntentId: null,
    });

    expect(
      await getReceiptUrlForPayment(paymentId, memberAbility(userId)),
    ).toBeNull();
  });
});

describe("getReceiptUrlForPayment", () => {
  it("returns null for a payment that doesn't belong to the user", async () => {
    const ownerId = await insertUser("owner");
    const otherId = await insertUser("other");
    const registrationId = await insertRegistration(ownerId);
    const paymentId = await insertPayment(registrationId);

    const result = await getReceiptUrlForPayment(
      paymentId,
      memberAbility(otherId),
    );

    expect(result).toBeNull();
    expect(retrievePaymentIntent).not.toHaveBeenCalled();
  });

  it("returns null for a payment that never captured money", async () => {
    const userId = await insertUser();
    const registrationId = await insertRegistration(userId);
    const paymentId = await insertPayment(registrationId, {
      status: "pending",
    });

    const result = await getReceiptUrlForPayment(
      paymentId,
      memberAbility(userId),
    );

    expect(result).toBeNull();
    expect(retrievePaymentIntent).not.toHaveBeenCalled();
  });

  it("returns the Stripe-hosted receipt url for a succeeded payment", async () => {
    const userId = await insertUser();
    const registrationId = await insertRegistration(userId);
    const paymentId = await insertPayment(registrationId, {
      stripePaymentIntentId: "pi_test_1",
    });

    const result = await getReceiptUrlForPayment(
      paymentId,
      memberAbility(userId),
    );

    expect(result).toBe("https://pay.stripe.com/receipts/test");
    expect(retrievePaymentIntent).toHaveBeenCalledWith("pi_test_1", {
      expand: ["latest_charge"],
    });
  });

  it("returns null when Stripe can't be reached", async () => {
    const userId = await insertUser();
    const registrationId = await insertRegistration(userId);
    const paymentId = await insertPayment(registrationId);
    retrievePaymentIntent.mockRejectedValueOnce(new Error("network error"));

    const result = await getReceiptUrlForPayment(
      paymentId,
      memberAbility(userId),
    );

    expect(result).toBeNull();
  });
});
