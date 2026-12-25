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
import type Stripe from "stripe";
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
  eventCategories,
  eventTierSettings,
  events,
  payments,
  registrationTiers,
  registrations,
  user,
} from "~/lib/db/schema";
import { reconcileWaitlist } from "~/lib/events/waitlistReconciliation.server";
import { eventTimes } from "~/test/events";

import { testAdapter } from "@ballast-js/errors";
import { errors } from "~/lib/errors";

const createPaymentIntent = vi.fn<() => Promise<Stripe.PaymentIntent>>();
const createRefund = vi.fn<() => Promise<Stripe.Refund>>();
const stripe = {
  paymentIntents: { create: createPaymentIntent },
  refunds: { create: createRefund },
};

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
beforeEach(() => {
  // Braces on purpose: returning the mock would make vitest call it as a
  // cleanup callback after the test.
  createPaymentIntent.mockReset();
  createRefund.mockReset();
});
afterEach(rollbackDb);

const NOW = new Date("2026-06-13T12:00:00Z");

async function setup(opts: {
  capacity: number | null;
  price?: number | null;
  eventStatus?: "scheduled" | "cancelled";
}) {
  const [category] = await db
    .insert(eventCategories)
    .values({ name: "Open Mic", slug: "open-mic" })
    .returning({ id: eventCategories.id });
  const [tier] = await db
    .insert(registrationTiers)
    .values({
      categoryId: category.id,
      name: "Attendee",
      slug: "attendee",
      sortOrder: 1,
    })
    .returning({ id: registrationTiers.id });
  const [event] = await db
    .insert(events)
    .values({
      categoryId: category.id,
      originalDate: "2026-06-20",
      ...eventTimes({
        date: "2026-06-20",
        startTime: "19:00:00",
        endTime: "21:00:00",
      }),
      title: "Test Event",
      status: opts.eventStatus ?? "scheduled",
    })
    .returning({ id: events.id });
  await db.insert(eventTierSettings).values({
    eventId: event.id,
    tierId: tier.id,
    capacity: opts.capacity,
    price: opts.price ?? null,
  });
  return { eventId: event.id, tierId: tier.id };
}

async function addRegistration(opts: {
  eventId: number;
  tierId: number;
  userId: string;
  status: "confirmed" | "waitlisted" | "awaiting_payment" | "cancelled";
  createdAt?: Date;
  expiresAt?: Date;
  card?: boolean;
  couponId?: number;
}) {
  await db
    .insert(user)
    .values({
      id: opts.userId,
      name: opts.userId,
      email: `${opts.userId}@example.com`,
      stripeCustomerId: opts.card === false ? null : `cus_${opts.userId}`,
    })
    .onConflictDoNothing();
  const [reg] = await db
    .insert(registrations)
    .values({
      eventId: opts.eventId,
      tierId: opts.tierId,
      userId: opts.userId,
      status: opts.status,
      createdAt: opts.createdAt,
      expiresAt: opts.expiresAt,
      stripePaymentMethodId: opts.card === false ? null : `pm_${opts.userId}`,
      couponId: opts.couponId ?? null,
    })
    .returning({ id: registrations.id });
  return reg.id;
}

async function statusOf(registrationId: number) {
  const row = await db.query.registrations.findFirst({
    where: eq(registrations.id, registrationId),
  });
  return row?.status;
}

const reconcile = (eventId: number, tierId: number) =>
  reconcileWaitlist(eventId, tierId, () => stripe, db, NOW);

function intent(id: string, status: Stripe.PaymentIntent.Status) {
  return { id, status } as Stripe.PaymentIntent;
}

describe("reconcileWaitlist — free tier", () => {
  it("fills only the free capacity, oldest waitlisted first", async () => {
    const { eventId, tierId } = await setup({ capacity: 2 });
    await addRegistration({
      eventId,
      tierId,
      userId: "c1",
      status: "confirmed",
    });
    const first = await addRegistration({
      eventId,
      tierId,
      userId: "w1",
      status: "waitlisted",
      createdAt: new Date("2026-06-01T00:00:00Z"),
    });
    const second = await addRegistration({
      eventId,
      tierId,
      userId: "w2",
      status: "waitlisted",
      createdAt: new Date("2026-06-02T00:00:00Z"),
    });

    const results = await reconcile(eventId, tierId);

    expect(results).toEqual([
      {
        registrationId: first,
        outcome: "confirmed",
      },
    ]);
    expect(await statusOf(first)).toBe("confirmed");
    expect(await statusOf(second)).toBe("waitlisted");
  });

  it("does nothing the second time, because the room is already used", async () => {
    const { eventId, tierId } = await setup({ capacity: 1 });
    await addRegistration({
      eventId,
      tierId,
      userId: "w1",
      status: "waitlisted",
    });
    const other = await addRegistration({
      eventId,
      tierId,
      userId: "w2",
      status: "waitlisted",
    });

    expect(await reconcile(eventId, tierId)).toHaveLength(1);
    expect(await reconcile(eventId, tierId)).toEqual([]);
    expect(await reconcile(eventId, tierId)).toEqual([]);
    expect(await statusOf(other)).toBe("waitlisted");
  });

  it("promotes everyone waiting when capacity is unlimited", async () => {
    const { eventId, tierId } = await setup({ capacity: null });
    await addRegistration({
      eventId,
      tierId,
      userId: "w1",
      status: "waitlisted",
    });
    await addRegistration({
      eventId,
      tierId,
      userId: "w2",
      status: "waitlisted",
    });

    expect(await reconcile(eventId, tierId)).toHaveLength(2);
  });

  it("counts a live checkout hold as taking a spot, but not an expired one", async () => {
    const { eventId, tierId } = await setup({ capacity: 2 });
    await addRegistration({
      eventId,
      tierId,
      userId: "live",
      status: "awaiting_payment",
      expiresAt: new Date(NOW.getTime() + 60_000),
      card: false,
    });
    await addRegistration({
      eventId,
      tierId,
      userId: "expired",
      status: "awaiting_payment",
      expiresAt: new Date(NOW.getTime() - 60_000),
      card: false,
    });
    const w1 = await addRegistration({
      eventId,
      tierId,
      userId: "w1",
      status: "waitlisted",
    });
    const w2 = await addRegistration({
      eventId,
      tierId,
      userId: "w2",
      status: "waitlisted",
    });

    await reconcile(eventId, tierId);

    expect(await statusOf(w1)).toBe("confirmed");
    expect(await statusOf(w2)).toBe("waitlisted");
  });

  it("fills a spot opened by raising the capacity", async () => {
    const { eventId, tierId } = await setup({ capacity: 1 });
    await addRegistration({
      eventId,
      tierId,
      userId: "c1",
      status: "confirmed",
    });
    const waiting = await addRegistration({
      eventId,
      tierId,
      userId: "w1",
      status: "waitlisted",
    });
    expect(await reconcile(eventId, tierId)).toEqual([]);

    await db
      .update(eventTierSettings)
      .set({ capacity: 2 })
      .where(eq(eventTierSettings.eventId, eventId));

    expect(await reconcile(eventId, tierId)).toHaveLength(1);
    expect(await statusOf(waiting)).toBe("confirmed");
  });

  it("does not touch a waitlisted registration in a different tier", async () => {
    const { eventId, tierId } = await setup({ capacity: null });
    const event = await db.query.events.findFirst({
      where: eq(events.id, eventId),
    });
    const [otherTier] = await db
      .insert(registrationTiers)
      .values({
        categoryId: event!.categoryId!,
        name: "Performer",
        slug: "performer",
        sortOrder: 0,
      })
      .returning({ id: registrationTiers.id });
    const otherTierRegistration = await addRegistration({
      eventId,
      tierId: otherTier.id,
      userId: "w1",
      status: "waitlisted",
    });

    expect(await reconcile(eventId, tierId)).toEqual([]);
    expect(await statusOf(otherTierRegistration)).toBe("waitlisted");
  });

  it("promotes nobody into a cancelled event", async () => {
    const { eventId, tierId } = await setup({
      capacity: null,
      eventStatus: "cancelled",
    });
    const waiting = await addRegistration({
      eventId,
      tierId,
      userId: "w1",
      status: "waitlisted",
    });

    expect(await reconcile(eventId, tierId)).toEqual([]);
    expect(await statusOf(waiting)).toBe("waitlisted");
  });
});

describe("reconcileWaitlist — priced tier", () => {
  it("charges the saved card with an idempotency key and confirms on success", async () => {
    const { eventId, tierId } = await setup({ capacity: 1, price: 1000 });
    const waiting = await addRegistration({
      eventId,
      tierId,
      userId: "w1",
      status: "waitlisted",
    });
    createPaymentIntent.mockResolvedValue(intent("pi_1", "succeeded"));

    const results = await reconcile(eventId, tierId);

    expect(results).toEqual([
      {
        registrationId: waiting,
        outcome: "confirmed",
      },
    ]);
    expect(createPaymentIntent).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 1000,
        customer: "cus_w1",
        payment_method: "pm_w1",
        off_session: true,
        confirm: true,
      }),
      { idempotencyKey: `waitlist-promotion-${waiting}` },
    );
    expect(await statusOf(waiting)).toBe("confirmed");
    const payment = await db.query.payments.findFirst({
      where: eq(payments.registrationId, waiting),
    });
    expect(payment).toMatchObject({
      stripePaymentIntentId: "pi_1",
      amount: 1000,
      status: "succeeded",
    });
  });

  it("holds the spot for a declined card and does not charge the next person", async () => {
    const { eventId, tierId } = await setup({ capacity: 1, price: 1000 });
    const first = await addRegistration({
      eventId,
      tierId,
      userId: "w1",
      status: "waitlisted",
      createdAt: new Date("2026-06-01T00:00:00Z"),
    });
    const second = await addRegistration({
      eventId,
      tierId,
      userId: "w2",
      status: "waitlisted",
      createdAt: new Date("2026-06-02T00:00:00Z"),
    });
    createPaymentIntent.mockResolvedValue(
      intent("pi_declined", "requires_payment_method"),
    );

    const results = await reconcile(eventId, tierId);

    expect(results).toEqual([
      {
        registrationId: first,
        outcome: "awaiting_payment",
      },
    ]);
    expect(createPaymentIntent).toHaveBeenCalledTimes(1);
    const held = await db.query.registrations.findFirst({
      where: eq(registrations.id, first),
    });
    expect(held?.status).toBe("awaiting_payment");
    expect(held?.expiresAt?.getTime()).toBeGreaterThan(NOW.getTime());
    expect(await statusOf(second)).toBe("waitlisted");
    const payment = await db.query.payments.findFirst({
      where: eq(payments.registrationId, first),
    });
    expect(payment?.status).toBe("pending");
  });

  it("claims every spot that fits at once, in waitlist order, whatever happens to each charge", async () => {
    const { eventId, tierId } = await setup({ capacity: 2, price: 1000 });
    const ids: number[] = [];
    for (const [i, userId] of ["w1", "w2", "w3"].entries()) {
      ids.push(
        await addRegistration({
          eventId,
          tierId,
          userId,
          status: "waitlisted",
          createdAt: new Date(`2026-06-0${i + 1}T00:00:00Z`),
        }),
      );
    }
    // The first card is declined, the second charge goes through.
    createPaymentIntent
      .mockResolvedValueOnce(intent("pi_declined", "requires_payment_method"))
      .mockResolvedValueOnce(intent("pi_ok", "succeeded"));

    const results = await reconcile(eventId, tierId);

    expect(results).toEqual([
      { registrationId: ids[0], outcome: "awaiting_payment" },
      { registrationId: ids[1], outcome: "confirmed" },
    ]);
    // A declined card keeps its spot, so the third person isn't let in.
    expect(await statusOf(ids[0])).toBe("awaiting_payment");
    expect(await statusOf(ids[1])).toBe("confirmed");
    expect(await statusOf(ids[2])).toBe("waitlisted");
    expect(createPaymentIntent).toHaveBeenCalledTimes(2);
  });

  it("skips a registration with no saved card and promotes the next eligible one", async () => {
    const { eventId, tierId } = await setup({ capacity: 1, price: 1000 });
    const noCard = await addRegistration({
      eventId,
      tierId,
      userId: "nocard",
      status: "waitlisted",
      card: false,
      createdAt: new Date("2026-06-01T00:00:00Z"),
    });
    const withCard = await addRegistration({
      eventId,
      tierId,
      userId: "card",
      status: "waitlisted",
      createdAt: new Date("2026-06-02T00:00:00Z"),
    });
    createPaymentIntent.mockResolvedValue(intent("pi_1", "succeeded"));

    await reconcile(eventId, tierId);

    expect(await statusOf(noCard)).toBe("waitlisted");
    expect(await statusOf(withCard)).toBe("confirmed");
  });

  it("charges the coupon-discounted amount", async () => {
    const { eventId, tierId } = await setup({ capacity: 1, price: 1000 });
    const [coupon] = await db
      .insert(coupons)
      .values({
        code: "TWENTY",
        discountType: "percent",
        discountValue: 20,
      })
      .returning({ id: coupons.id });
    const waiting = await addRegistration({
      eventId,
      tierId,
      userId: "w1",
      status: "waitlisted",
      couponId: coupon.id,
    });
    createPaymentIntent.mockResolvedValue(intent("pi_1", "succeeded"));

    await reconcile(eventId, tierId);

    expect(createPaymentIntent).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 800 }),
      expect.anything(),
    );
    const reg = await db.query.registrations.findFirst({
      where: eq(registrations.id, waiting),
    });
    expect(reg).toMatchObject({ status: "confirmed", discountAmount: 200 });
  });

  it("promotes nobody when every waitlisted registration lacks a card", async () => {
    const { eventId, tierId } = await setup({ capacity: 2, price: 1000 });
    const waiting = await addRegistration({
      eventId,
      tierId,
      userId: "nocard",
      status: "waitlisted",
      card: false,
    });

    expect(await reconcile(eventId, tierId)).toEqual([]);
    expect(await statusOf(waiting)).toBe("waitlisted");
    expect(createPaymentIntent).not.toHaveBeenCalled();
  });

  it("confirms without charging for a 100%-off coupon", async () => {
    const { eventId, tierId } = await setup({ capacity: 1, price: 1000 });
    const [coupon] = await db
      .insert(coupons)
      .values({
        code: "WAITFREE",
        discountType: "percent",
        discountValue: 100,
      })
      .returning({ id: coupons.id });
    const waiting = await addRegistration({
      eventId,
      tierId,
      userId: "w1",
      status: "waitlisted",
      couponId: coupon.id,
    });

    const results = await reconcile(eventId, tierId);

    expect(results).toEqual([
      {
        registrationId: waiting,
        outcome: "confirmed",
      },
    ]);
    expect(createPaymentIntent).not.toHaveBeenCalled();
    const reg = await db.query.registrations.findFirst({
      where: eq(registrations.id, waiting),
    });
    expect(reg).toMatchObject({ status: "confirmed", discountAmount: 1000 });
  });

  it("finishes the charge of a hold a crashed run left uncharged, without a second payment", async () => {
    const { eventId, tierId } = await setup({ capacity: 1, price: 1000 });
    const waiting = await addRegistration({
      eventId,
      tierId,
      userId: "w1",
      status: "waitlisted",
    });
    // The first run claims the spot but cannot reach Stripe.
    createPaymentIntent.mockRejectedValueOnce(new Error("network down"));
    expect(await reconcile(eventId, tierId)).toEqual([]);
    expect(await statusOf(waiting)).toBe("awaiting_payment");
    expect(await db.select().from(payments)).toHaveLength(0);

    // The next run finds the uncharged hold and charges it, with the same key.
    createPaymentIntent.mockResolvedValue(intent("pi_1", "succeeded"));
    const results = await reconcile(eventId, tierId);

    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ outcome: "confirmed" });
    expect(createPaymentIntent).toHaveBeenLastCalledWith(expect.anything(), {
      idempotencyKey: `waitlist-promotion-${waiting}`,
    });
    expect(await statusOf(waiting)).toBe("confirmed");
    expect(await db.select().from(payments)).toHaveLength(1);
  });

  it("records nothing twice when another run already recorded the same PaymentIntent", async () => {
    const { eventId, tierId } = await setup({ capacity: 1, price: 1000 });
    const waiting = await addRegistration({
      eventId,
      tierId,
      userId: "w1",
      status: "waitlisted",
    });
    // While this run is talking to Stripe, a concurrent run replays the same
    // keyed charge, gets the same PaymentIntent, and records it first.
    createPaymentIntent.mockImplementation(async () => {
      await db
        .update(registrations)
        .set({ status: "confirmed" })
        .where(eq(registrations.id, waiting));
      await db.insert(payments).values({
        registrationId: waiting,
        stripePaymentIntentId: "pi_1",
        amount: 1000,
        currency: "usd",
        status: "succeeded",
      });
      return intent("pi_1", "succeeded");
    });

    const results = await reconcile(eventId, tierId);

    expect(results).toEqual([]);
    expect(await db.select().from(payments)).toHaveLength(1);
  });

  it("refunds a charge that succeeded after its hold was cancelled in the meantime", async () => {
    const { eventId, tierId } = await setup({ capacity: 1, price: 1000 });
    const waiting = await addRegistration({
      eventId,
      tierId,
      userId: "w1",
      status: "waitlisted",
    });
    // While the charge is in flight the hold is cancelled (it expired, or the
    // attendee cancelled), so the card is charged for a spot they no longer have.
    createPaymentIntent.mockImplementation(async () => {
      await db
        .update(registrations)
        .set({ status: "cancelled" })
        .where(eq(registrations.id, waiting));
      return intent("pi_1", "succeeded");
    });
    createRefund.mockResolvedValue({ id: "re_1" } as Stripe.Refund);

    const results = await reconcile(eventId, tierId);

    // Nothing to tell the attendee: they weren't promoted.
    expect(results).toEqual([]);
    expect(await statusOf(waiting)).toBe("cancelled");
    expect(createRefund).toHaveBeenCalledTimes(1);
    expect(createRefund).toHaveBeenCalledWith({
      payment_intent: "pi_1",
      amount: 1000,
    });
    const [payment] = await db.select().from(payments);
    expect(payment).toMatchObject({
      registrationId: waiting,
      stripePaymentIntentId: "pi_1",
      stripeRefundId: "re_1",
    });
  });

  it("reports it, and carries on, when refunding that charge fails", async () => {
    const { eventId, tierId } = await setup({ capacity: 1, price: 1000 });
    const waiting = await addRegistration({
      eventId,
      tierId,
      userId: "w1",
      status: "waitlisted",
    });
    createPaymentIntent.mockImplementation(async () => {
      await db
        .update(registrations)
        .set({ status: "cancelled" })
        .where(eq(registrations.id, waiting));
      return intent("pi_1", "succeeded");
    });
    const failure = new Error("Stripe is unreachable");
    createRefund.mockRejectedValue(failure);
    const reported = testAdapter();
    errors.use(reported);
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(reconcile(eventId, tierId)).resolves.toEqual([]);

    logged.mockRestore();
    expect(reported.reports).toContainEqual({
      error: failure,
      context: expect.objectContaining({
        extra: { registrationId: waiting, paymentIntentId: "pi_1" },
      }),
    });
    // The payment is still recorded, unrefunded, for someone to refund by hand.
    const [payment] = await db.select().from(payments);
    expect(payment).toMatchObject({
      status: "succeeded",
      stripeRefundId: null,
    });
  });

  it("doesn't refund a charge that confirmed the registration", async () => {
    const { eventId, tierId } = await setup({ capacity: 1, price: 1000 });
    await addRegistration({
      eventId,
      tierId,
      userId: "w1",
      status: "waitlisted",
    });
    createPaymentIntent.mockResolvedValue(intent("pi_1", "succeeded"));

    await reconcile(eventId, tierId);

    expect(createRefund).not.toHaveBeenCalled();
  });
});
