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
import { action } from "~/routes/api/card-setup-coupon";
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";
import { userContext } from "~/lib/auth-context";
import {
  coupons,
  eventCategories,
  events,
  eventTierSettings,
  registrationRequests,
  registrationTiers,
  registrations,
  user,
} from "~/lib/db/schema";
import { eventTimes } from "~/test/events";

const updateSetupIntent = vi.fn<() => Promise<{ id: string }>>(async () => ({
  id: "seti_test",
}));
vi.mock("~/lib/stripe.server", () => ({
  getStripeClient: () => ({
    setupIntents: { update: updateSetupIntent },
  }),
}));

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
beforeEach(() => {
  updateSetupIntent.mockClear();
});
afterEach(rollbackDb);

function makeArgs(userId: string | null, body: object) {
  const context = new Map();
  context.set(readDbContext, db);
  context.set(userContext, userId ? { id: userId, roles: [] } : null);
  return {
    request: new Request("http://localhost/api/card-setup-coupon", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    params: {},
    context,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

async function insertFixtures(price = 1000) {
  const [category] = await db
    .insert(eventCategories)
    .values({ name: "Showcase", slug: `showcase-${Math.random()}` })
    .returning({ id: eventCategories.id });
  const [tier] = await db
    .insert(registrationTiers)
    .values({ categoryId: category.id, name: "Performer", slug: "performer" })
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
  await db
    .insert(eventTierSettings)
    .values({ eventId: event.id, tierId: tier.id, price });
  return { eventId: event.id, tierId: tier.id };
}

async function insertWaitlistedRegistration(userId = "u1", price = 1000) {
  const { eventId, tierId } = await insertFixtures(price);
  await db
    .insert(user)
    .values({ id: userId, name: userId, email: `${userId}@example.com` })
    .onConflictDoNothing();
  const [registration] = await db
    .insert(registrations)
    .values({ eventId, tierId, userId, status: "waitlisted" })
    .returning({ id: registrations.id });
  return registration.id;
}

async function insertPendingApplication(userId = "u1", price = 1000) {
  const { eventId, tierId } = await insertFixtures(price);
  await db
    .insert(user)
    .values({ id: userId, name: userId, email: `${userId}@example.com` })
    .onConflictDoNothing();
  const [request] = await db
    .insert(registrationRequests)
    .values({ eventId, tierId, userId, status: "pending" })
    .returning({ id: registrationRequests.id });
  return request.id;
}

async function insertCoupon(opts: {
  code: string;
  discountType: "percent" | "fixed_cents";
  discountValue: number;
}) {
  const [coupon] = await db
    .insert(coupons)
    .values({
      code: opts.code,
      discountType: opts.discountType,
      discountValue: opts.discountValue,
    })
    .returning();
  return coupon;
}

describe("api/card-setup-coupon action", () => {
  it("returns 401 for a signed-out visitor", async () => {
    const response = await action(makeArgs(null, { setupIntentId: "seti_1" }));
    expect(response.status).toBe(401);
  });

  it("stashes the coupon on a waitlisted registration's SetupIntent metadata", async () => {
    const coupon = await insertCoupon({
      code: "WAIT10",
      discountType: "percent",
      discountValue: 10,
    });
    const registrationId = await insertWaitlistedRegistration();

    const response = await action(
      makeArgs("u1", {
        setupIntentId: "seti_test",
        registrationId,
        couponCode: "wait10",
      }),
    );
    const json = await response.json();

    expect(json).toEqual({ ok: true, discountAmount: 100 });
    expect(updateSetupIntent).toHaveBeenCalledWith("seti_test", {
      metadata: {
        registrationId: String(registrationId),
        couponId: String(coupon.id),
        discountAmount: "100",
      },
    });
  });

  it("stashes the coupon on a pending application's SetupIntent metadata", async () => {
    const coupon = await insertCoupon({
      code: "APPLY10",
      discountType: "fixed_cents",
      discountValue: 300,
    });
    const requestId = await insertPendingApplication();

    const response = await action(
      makeArgs("u1", {
        setupIntentId: "seti_test",
        requestId,
        couponCode: "APPLY10",
      }),
    );
    const json = await response.json();

    expect(json).toEqual({ ok: true, discountAmount: 300 });
    expect(updateSetupIntent).toHaveBeenCalledWith("seti_test", {
      metadata: {
        requestId: String(requestId),
        couponId: String(coupon.id),
        discountAmount: "300",
      },
    });
  });

  it("returns an error for an invalid coupon code and leaves metadata untouched", async () => {
    const registrationId = await insertWaitlistedRegistration();

    const response = await action(
      makeArgs("u1", {
        setupIntentId: "seti_test",
        registrationId,
        couponCode: "NOPE",
      }),
    );
    const json = await response.json();

    expect(json).toEqual({ error: "This coupon code isn't valid" });
    expect(updateSetupIntent).not.toHaveBeenCalled();
  });

  it("resets metadata to no-coupon when the code is cleared", async () => {
    const registrationId = await insertWaitlistedRegistration();

    const response = await action(
      makeArgs("u1", {
        setupIntentId: "seti_test",
        registrationId,
        couponCode: "",
      }),
    );
    const json = await response.json();

    expect(json).toEqual({ ok: true, discountAmount: null });
    expect(updateSetupIntent).toHaveBeenCalledWith("seti_test", {
      metadata: { registrationId: String(registrationId) },
    });
  });

  it("returns 404 for another user's registration", async () => {
    const registrationId = await insertWaitlistedRegistration("u1");

    const response = await action(
      makeArgs("u2", {
        setupIntentId: "seti_test",
        registrationId,
        couponCode: "",
      }),
    );
    expect(response.status).toBe(404);
  });

  it("returns 404 for another user's application, and stashes nothing", async () => {
    const requestId = await insertPendingApplication();

    const response = await action(
      makeArgs("u2", {
        setupIntentId: "seti_test",
        requestId,
        couponCode: "",
      }),
    );

    expect(response.status).toBe(404);
    expect(updateSetupIntent).not.toHaveBeenCalled();
  });

  it("returns an error when the registration is no longer waitlisted", async () => {
    const registrationId = await insertWaitlistedRegistration();
    await db
      .update(registrations)
      .set({ status: "confirmed" })
      .where(eq(registrations.id, registrationId));

    const response = await action(
      makeArgs("u1", {
        setupIntentId: "seti_test",
        registrationId,
        couponCode: "",
      }),
    );
    const json = await response.json();
    expect(json).toEqual({
      error: "This registration is no longer waitlisted",
    });
  });
});
