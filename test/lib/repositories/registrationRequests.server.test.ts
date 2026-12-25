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
  coupons,
  eventCategories,
  events,
  registrationTiers,
  user,
} from "~/lib/db/schema";
import {
  countPendingByEvent,
  countPendingByEventAndTier,
  countPendingWithCoupon,
  findPendingRequest,
  findRequestById,
  insertRequest,
  listPendingRequestEventIdsOfUser,
  listPendingRequestsOfUserWithEvents,
  listRequestsForEvents,
  listRequestsWithEventAndTier,
  updatePendingRequest,
  updateRequest,
  userHasPendingRequestCondition,
} from "~/lib/repositories/registrationRequests.server";
import { eventTimes } from "~/test/events";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

/**
 * Two events, two tiers and two users. "ann" has a pending request (with a
 * coupon) for the first event, "bob" an accepted one there and a pending one
 * for the second event's other tier.
 */
async function seed() {
  const [category] = await db
    .insert(eventCategories)
    .values({ name: "Showcase", slug: "showcase", color: "#123456" })
    .returning();
  const insertEvent = async (title: string, date: string) => {
    const [event] = await db
      .insert(events)
      .values({
        title,
        categoryId: category.id,
        originalDate: date,
        ...eventTimes({ date, startTime: "19:00:00", endTime: "21:00:00" }),
      })
      .returning();
    return event.id;
  };
  const insertTier = async (name: string, sortOrder: number) => {
    const [tier] = await db
      .insert(registrationTiers)
      .values({
        categoryId: category.id,
        name,
        slug: name.toLowerCase(),
        sortOrder,
      })
      .returning();
    return tier.id;
  };
  const first = await insertEvent("First", "2026-06-13");
  const second = await insertEvent("Second", "2026-07-11");
  const performer = await insertTier("Performer", 0);
  const host = await insertTier("Host", 1);
  for (const id of ["ann", "bob"]) {
    await db.insert(user).values({ id, name: id, email: `${id}@example.com` });
  }
  const [coupon] = await db
    .insert(coupons)
    .values({ code: "HALF", discountType: "percent", discountValue: 50 })
    .returning();

  const request = (
    eventId: number,
    tierId: number,
    userId: string,
    values: { status?: "accepted"; couponId?: number } = {},
  ) =>
    insertRequest(db, {
      eventId,
      tierId,
      userId,
      additionalInfo: { answers: {} },
      ...values,
    });
  const annFirst = await request(first, performer, "ann", {
    couponId: coupon.id,
  });
  const bobFirst = await request(first, performer, "bob", {
    status: "accepted",
    couponId: coupon.id,
  });
  const bobSecond = await request(second, host, "bob");

  return {
    first,
    second,
    performer,
    host,
    couponId: coupon.id,
    annFirst: annFirst.id,
    bobFirst: bobFirst.id,
    bobSecond: bobSecond.id,
  };
}

describe("finding requests", () => {
  it("finds by id", async () => {
    const s = await seed();

    expect((await findRequestById(db, s.annFirst))?.userId).toBe("ann");
    expect(await findRequestById(db, -1)).toBeUndefined();
  });

  it("finds only a pending request for that event, tier and user", async () => {
    const s = await seed();

    const found = await findPendingRequest(db, s.first, s.performer, "ann");

    expect(found?.id).toBe(s.annFirst);
    expect(
      await findPendingRequest(db, s.first, s.performer, "bob"),
    ).toBeUndefined();
    expect(
      await findPendingRequest(db, s.first, s.host, "ann"),
    ).toBeUndefined();
  });
});

describe("listing requests", () => {
  it("lists every status for the given events and tiers, oldest first", async () => {
    const s = await seed();

    const rows = await listRequestsForEvents(db, [s.first], [s.performer]);

    expect(rows.map((r) => r.id)).toEqual([s.annFirst, s.bobFirst]);
  });

  it("lists all requests with their event's schedule and tier name", async () => {
    const s = await seed();

    const rows = await listRequestsWithEventAndTier(db);

    expect(rows.map((r) => [r.request.id, r.tierName])).toEqual([
      [s.annFirst, "Performer"],
      [s.bobFirst, "Performer"],
      [s.bobSecond, "Host"],
    ]);
    expect(rows[0].timeZone).toBeDefined();
  });

  it("lists a user's pending requests with event, tier and category", async () => {
    const s = await seed();

    const rows = await listPendingRequestsOfUserWithEvents(db, "bob");

    expect(rows).toEqual([
      expect.objectContaining({
        requestId: s.bobSecond,
        event: expect.objectContaining({ id: s.second }),
        eventSeries: null,
        tierName: "Host",
        categoryName: "Showcase",
        categorySlug: "showcase",
        categoryColor: "#123456",
      }),
    ]);
  });

  it("lists which events a user has a pending request for", async () => {
    const s = await seed();

    expect(
      await listPendingRequestEventIdsOfUser(db, "bob", [s.first, s.second]),
    ).toEqual([{ eventId: s.second }]);
  });
});

describe("counting pending requests", () => {
  it("counts by event, and by event and tier", async () => {
    const s = await seed();
    const eventIds = [s.first, s.second];

    expect(await countPendingByEvent(db, eventIds, [s.performer])).toEqual([
      { eventId: s.first, count: 1 },
    ]);
    expect(
      await countPendingByEventAndTier(db, [s.second], [s.performer, s.host]),
    ).toEqual([{ eventId: s.second, tierId: s.host, count: 1 }]);
  });

  it("counts only pending requests holding a coupon", async () => {
    const s = await seed();

    expect(await countPendingWithCoupon(db, s.couponId)).toBe(1);
  });
});

describe("updating requests", () => {
  it("updates one request", async () => {
    const s = await seed();

    await updateRequest(db, s.annFirst, { status: "rejected" });

    expect((await findRequestById(db, s.annFirst))?.status).toBe("rejected");
    expect((await findRequestById(db, s.bobSecond))?.status).toBe("pending");
  });

  it("updatePendingRequest leaves a decided request alone", async () => {
    const s = await seed();

    for (const id of [s.annFirst, s.bobFirst]) {
      await updatePendingRequest(db, id, { stripePaymentMethodId: "pm_1" });
    }

    expect((await findRequestById(db, s.annFirst))?.stripePaymentMethodId).toBe(
      "pm_1",
    );
    expect(
      (await findRequestById(db, s.bobFirst))?.stripePaymentMethodId,
    ).toBeNull();
  });
});

describe("userHasPendingRequestCondition", () => {
  it("matches only events where the user's request is still pending", async () => {
    await seed();
    const titles = async (userId: string) =>
      db
        .select({ title: events.title })
        .from(events)
        .where(userHasPendingRequestCondition(db, userId));

    expect(await titles("ann")).toEqual([{ title: "First" }]);
    expect(await titles("bob")).toEqual([{ title: "Second" }]);
  });
});
