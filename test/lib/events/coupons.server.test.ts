import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import {
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  db,
  insertTestUser,
} from "~/test/db";
import {
  computeDiscountAmount,
  countCouponUsage,
  findApplicableCoupon,
  normalizeCouponCode,
  resolveCouponForCheckout,
  type Coupon,
} from "~/lib/events/coupons.server";
import {
  coupons,
  eventCategories,
  events,
  eventSeries,
  registrationRequests,
  registrationTiers,
  registrations,
} from "~/lib/db/schema";
import { eventTimes } from "~/test/events";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

async function insertFixtures() {
  const [category] = await db
    .insert(eventCategories)
    .values({ name: "Showcase", slug: "showcase" })
    .returning({ id: eventCategories.id });
  const [tier] = await db
    .insert(registrationTiers)
    .values({ categoryId: category.id, name: "Attendee", slug: "attendee" })
    .returning({ id: registrationTiers.id });
  const [series] = await db
    .insert(eventSeries)
    .values({
      name: "Test Series",
      categoryId: category.id,
      startTime: "19:00:00",
      endTime: "21:00:00",
    })
    .returning({ id: eventSeries.id });
  const [event] = await db
    .insert(events)
    .values({
      seriesId: series.id,
      originalDate: "2026-06-13",
      ...eventTimes({
        date: "2026-06-13",
        startTime: "19:00:00",
        endTime: "21:00:00",
      }),
    })
    .returning({ id: events.id });
  const [otherEvent] = await db
    .insert(events)
    .values({
      categoryId: category.id,
      originalDate: "2026-07-01",
      ...eventTimes({
        date: "2026-07-01",
        startTime: "19:00:00",
        endTime: "21:00:00",
      }),
      title: "Standalone",
    })
    .returning({ id: events.id });
  return {
    seriesId: series.id,
    tierId: tier.id,
    eventId: event.id,
    otherEventId: otherEvent.id,
  };
}

async function insertCoupon(opts: {
  code: string;
  discountType: "percent" | "fixed_cents";
  discountValue: number;
  seriesId?: number | null;
  eventId?: number | null;
  maxRedemptions?: number | null;
  active?: boolean;
}): Promise<Coupon> {
  const [coupon] = await db
    .insert(coupons)
    .values({
      code: opts.code,
      discountType: opts.discountType,
      discountValue: opts.discountValue,
      seriesId: opts.seriesId ?? null,
      eventId: opts.eventId ?? null,
      maxRedemptions: opts.maxRedemptions ?? null,
      active: opts.active ?? true,
    })
    .returning();
  return coupon;
}

describe("normalizeCouponCode", () => {
  it("trims and uppercases", () => {
    expect(normalizeCouponCode("  spring10  ")).toBe("SPRING10");
  });
});

describe("computeDiscountAmount", () => {
  it("rounds a percent discount", () => {
    const coupon = { discountType: "percent", discountValue: 33 } as Coupon;
    expect(computeDiscountAmount(1000, coupon)).toBe(330);
  });

  it("clamps a percent discount to the price", () => {
    const coupon = { discountType: "percent", discountValue: 100 } as Coupon;
    expect(computeDiscountAmount(1000, coupon)).toBe(1000);
  });

  it("clamps a fixed_cents discount larger than the price", () => {
    const coupon = {
      discountType: "fixed_cents",
      discountValue: 5000,
    } as Coupon;
    expect(computeDiscountAmount(1000, coupon)).toBe(1000);
  });

  it("passes through a fixed_cents discount smaller than the price", () => {
    const coupon = {
      discountType: "fixed_cents",
      discountValue: 300,
    } as Coupon;
    expect(computeDiscountAmount(1000, coupon)).toBe(300);
  });
});

describe("findApplicableCoupon", () => {
  it("finds a global coupon regardless of event/series", async () => {
    const { eventId, seriesId } = await insertFixtures();
    await insertCoupon({
      code: "GLOBAL10",
      discountType: "percent",
      discountValue: 10,
    });

    const result = await findApplicableCoupon("global10", {
      eventId,
      seriesId,
    });
    expect("coupon" in result).toBe(true);
  });

  it("finds a series-scoped coupon for an event in that series", async () => {
    const { eventId, seriesId } = await insertFixtures();
    await insertCoupon({
      code: "SERIESONLY",
      discountType: "percent",
      discountValue: 10,
      seriesId,
    });

    const result = await findApplicableCoupon("SERIESONLY", {
      eventId,
      seriesId,
    });
    expect("coupon" in result).toBe(true);
  });

  it("rejects a series-scoped coupon for a different series", async () => {
    const { eventId, seriesId } = await insertFixtures();
    await insertCoupon({
      code: "SERIESONLY",
      discountType: "percent",
      discountValue: 10,
      seriesId,
    });

    const result = await findApplicableCoupon("SERIESONLY", {
      eventId,
      seriesId: seriesId + 1000,
    });
    expect(result).toEqual({
      error: "This coupon code isn't valid for this event",
    });
  });

  it("rejects an event-scoped coupon for a different event", async () => {
    const { eventId, otherEventId, seriesId } = await insertFixtures();
    await insertCoupon({
      code: "EVENTONLY",
      discountType: "percent",
      discountValue: 10,
      eventId,
    });

    const result = await findApplicableCoupon("EVENTONLY", {
      eventId: otherEventId,
      seriesId,
    });
    expect(result).toEqual({
      error: "This coupon code isn't valid for this event",
    });
  });

  it("rejects an inactive coupon", async () => {
    const { eventId, seriesId } = await insertFixtures();
    await insertCoupon({
      code: "OFF",
      discountType: "percent",
      discountValue: 10,
      active: false,
    });

    const result = await findApplicableCoupon("OFF", { eventId, seriesId });
    expect(result).toEqual({ error: "This coupon code isn't valid" });
  });

  it("rejects an unknown code", async () => {
    const { eventId, seriesId } = await insertFixtures();
    const result = await findApplicableCoupon("NOPE", { eventId, seriesId });
    expect(result).toEqual({ error: "This coupon code isn't valid" });
  });
});

describe("countCouponUsage", () => {
  it("counts registrations regardless of status (lifetime cap)", async () => {
    const { eventId, tierId } = await insertFixtures();
    const coupon = await insertCoupon({
      code: "COUNTME",
      discountType: "percent",
      discountValue: 10,
    });

    await db.insert(registrations).values({
      eventId,
      tierId,
      userId: await insertTestUser(),
      status: "confirmed",
      couponId: coupon.id,
      discountAmount: 100,
    });
    await db.insert(registrations).values({
      eventId,
      tierId,
      userId: await insertTestUser(),
      status: "cancelled",
      couponId: coupon.id,
      discountAmount: 100,
    });

    expect(await countCouponUsage(coupon.id)).toBe(2);
  });

  it("counts a pending registration request but not an accepted or rejected one", async () => {
    const { eventId, tierId } = await insertFixtures();
    const coupon = await insertCoupon({
      code: "REQCOUNT",
      discountType: "percent",
      discountValue: 10,
    });

    await db.insert(registrationRequests).values({
      eventId,
      tierId,
      status: "pending",
      couponId: coupon.id,
    });
    await db.insert(registrationRequests).values({
      eventId,
      tierId,
      status: "accepted",
      couponId: coupon.id,
    });
    await db.insert(registrationRequests).values({
      eventId,
      tierId,
      status: "rejected",
      couponId: coupon.id,
    });

    expect(await countCouponUsage(coupon.id)).toBe(1);
  });
});

describe("resolveCouponForCheckout", () => {
  it("returns the discounted amount for a valid coupon under its limit", async () => {
    const { eventId, seriesId } = await insertFixtures();
    const coupon = await insertCoupon({
      code: "OK20",
      discountType: "percent",
      discountValue: 20,
      maxRedemptions: 2,
    });

    const result = await resolveCouponForCheckout(
      "ok20",
      { eventId, seriesId, price: 1000 },
      db,
    );
    expect(result).toEqual({
      ok: true,
      couponId: coupon.id,
      discountAmount: 200,
      finalAmount: 800,
    });
  });

  it("errors once the lifetime redemption limit is reached", async () => {
    const { eventId, tierId, seriesId } = await insertFixtures();
    const coupon = await insertCoupon({
      code: "LIMIT1",
      discountType: "percent",
      discountValue: 20,
      maxRedemptions: 1,
    });
    await db.insert(registrations).values({
      eventId,
      tierId,
      userId: await insertTestUser(),
      status: "cancelled",
      couponId: coupon.id,
      discountAmount: 200,
    });

    const result = await resolveCouponForCheckout(
      "LIMIT1",
      { eventId, seriesId, price: 1000 },
      db,
    );
    expect(result).toEqual({
      error: "This coupon code has already been fully redeemed",
    });
  });

  it("propagates a scope error from findApplicableCoupon", async () => {
    const { eventId, otherEventId, seriesId } = await insertFixtures();
    await insertCoupon({
      code: "SCOPED",
      discountType: "percent",
      discountValue: 20,
      eventId,
    });

    const result = await resolveCouponForCheckout(
      "SCOPED",
      { eventId: otherEventId, seriesId, price: 1000 },
      db,
    );
    expect(result).toEqual({
      error: "This coupon code isn't valid for this event",
    });
  });
});
