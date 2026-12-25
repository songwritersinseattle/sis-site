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
  payments,
  registrationTiers,
  user,
} from "~/lib/db/schema";
import * as repo from "~/lib/repositories/registrations.server";
import { eventTimes } from "~/test/events";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

const now = new Date("2030-01-01T00:00:00Z");
const earlier = new Date("2029-12-31T00:00:00Z");
const later = new Date("2030-01-02T00:00:00Z");

/**
 * One upcoming event with a "Performer" tier (approval required) and an
 * "Attendee" tier. In the attendee tier: ann confirmed (with a coupon), bob
 * waitlisted, cat on a live hold with a saved card, dee on an expired hold,
 * eve cancelled. ann is also confirmed to perform.
 */
async function seed() {
  const [category] = await db
    .insert(eventCategories)
    .values({ name: "Showcase", slug: "showcase" })
    .returning();
  const [event] = await db
    .insert(events)
    .values({
      title: "Gala",
      categoryId: category.id,
      originalDate: "2099-06-13",
      ...eventTimes({
        date: "2099-06-13",
        startTime: "19:00:00",
        endTime: "21:00:00",
      }),
    })
    .returning();
  const [performer, attendee] = await db
    .insert(registrationTiers)
    .values([
      {
        categoryId: category.id,
        name: "Performer",
        slug: "performer",
        requiresApproval: true,
        sortOrder: 0,
      },
      {
        categoryId: category.id,
        name: "Attendee",
        slug: "attendee",
        sortOrder: 1,
      },
    ])
    .returning();
  const [coupon] = await db
    .insert(coupons)
    .values({ code: "HALF", discountType: "percent", discountValue: 50 })
    .returning();

  const register = async (
    id: string,
    values: Partial<Parameters<typeof repo.insertRegistration>[1]>,
  ) => {
    await db
      .insert(user)
      .values({ id, name: id, email: `${id}@example.com` })
      .onConflictDoNothing();
    const row = await repo.insertRegistration(db, {
      eventId: event.id,
      tierId: attendee.id,
      userId: id,
      status: "confirmed",
      ...values,
    });
    return row.id;
  };
  const ann = await register("ann", { couponId: coupon.id });
  const bob = await register("bob", { status: "waitlisted" });
  const cat = await register("cat", {
    status: "awaiting_payment",
    expiresAt: later,
    stripePaymentMethodId: "pm_1",
  });
  const dee = await register("dee", {
    status: "awaiting_payment",
    expiresAt: earlier,
  });
  const eve = await register("eve", { status: "cancelled" });
  const annPerforming = await register("ann", { tierId: performer.id });

  return {
    eventId: event.id,
    performer: performer.id,
    attendee: attendee.id,
    couponId: coupon.id,
    ann,
    bob,
    cat,
    dee,
    eve,
    annPerforming,
  };
}

const ids = (rows: { id: number }[]) => rows.map((r) => r.id).sort();
const sorted = (...values: number[]) => values.sort();

describe("finding one registration", () => {
  it("finds by id, active and confirmed", async () => {
    const s = await seed();

    expect((await repo.findRegistrationById(db, s.bob))?.userId).toBe("bob");
    expect(
      (await repo.findActiveRegistration(db, s.eventId, s.attendee, "bob"))?.id,
    ).toBe(s.bob);
    expect(
      await repo.findActiveRegistration(db, s.eventId, s.attendee, "eve"),
    ).toBeUndefined();
    expect(
      await repo.findConfirmedRegistration(db, s.eventId, "ann"),
    ).toBeDefined();
    expect(
      await repo.findConfirmedRegistration(db, s.eventId, "bob"),
    ).toBeUndefined();
  });
});

describe("listing registrations", () => {
  it("filters by user, status and hold expiry", async () => {
    const s = await seed();

    expect(
      ids(await repo.listRegistrationsOfUserForEvent(db, s.eventId, "eve")),
    ).toEqual([s.eve]);
    expect(
      ids(await repo.listActiveRegistrationsOfEvent(db, s.eventId)),
    ).toEqual(sorted(s.ann, s.bob, s.cat, s.dee, s.annPerforming));
    expect(ids(await repo.listExpiredHolds(db, now))).toEqual([s.dee]);
    expect(ids(await repo.listWaitlisted(db, s.eventId, s.attendee))).toEqual([
      s.bob,
    ]);
    expect(await repo.listWaitlistedEventTiers(db, now)).toEqual([
      { eventId: s.eventId, tierId: s.attendee },
    ]);
  });

  it("lists only live holds with a saved card and no payment yet", async () => {
    const s = await seed();
    const uncharged = () =>
      repo.listUnchargedHolds(db, s.eventId, s.attendee, now);

    expect(ids(await uncharged())).toEqual([s.cat]);

    await db.insert(payments).values({
      registrationId: s.cat,
      stripePaymentIntentId: "pi_1",
      amount: 500,
      currency: "usd",
      status: "pending",
    });
    expect(await uncharged()).toEqual([]);
  });

  it("lists the people on an event", async () => {
    const s = await seed();
    const tier = [s.eventId, s.attendee] as const;

    expect(ids(await repo.listCheckInRows(db, s.eventId))).toEqual(
      sorted(s.ann, s.annPerforming),
    );
    expect(ids(await repo.listRosterRows(db, [s.eventId], s.attendee))).toEqual(
      [s.ann],
    );
    expect(ids(await repo.listRegistrantRows(db, ...tier))).toEqual(
      sorted(s.ann, s.bob),
    );
    expect(
      (await repo.listConfirmedWithUserName(db, ...tier)).map(
        (r) => r.user?.name,
      ),
    ).toEqual(["ann"]);
    expect(await repo.listConfirmedWithUserContact(db, s.eventId)).toHaveLength(
      2,
    );
    expect(
      await repo.listConfirmedNames(db, [s.eventId], [s.attendee]),
    ).toEqual([{ eventId: s.eventId, tierId: s.attendee, name: "ann" }]);
    expect(await repo.listRegistrationUserIds(db, [s.bob])).toEqual([
      { registrationId: s.bob, userId: "bob" },
    ]);
  });

  it("lists one user's registrations", async () => {
    const s = await seed();

    expect(await repo.listTierStatusesOfEvent(db, s.eventId)).toHaveLength(6);
    expect(await repo.listEventStatusesOfUser(db, "bob", [s.eventId])).toEqual([
      { eventId: s.eventId, status: "waitlisted" },
    ]);
    expect(
      await repo.listRegistrationsOfUserWithEvents(db, "eve"),
    ).toMatchObject([
      { registrationId: s.eve, tierName: "Attendee", categoryName: "Showcase" },
    ]);
    expect(
      await repo.listActiveRegistrationsOfUserWithEvents(db, "eve"),
    ).toEqual([]);
    expect(
      await repo.listApprovedPerformancesOfUser(db, "ann", -1, 5),
    ).toMatchObject([
      { registrationId: s.annPerforming, tierName: "Performer" },
    ]);
    expect(
      await repo.listApprovedPerformancesOfUser(db, "ann", s.eventId, 5),
    ).toEqual([]);
  });
});

describe("counting registrations", () => {
  it("counts confirmed, held and coupon use", async () => {
    const s = await seed();

    expect(await repo.countConfirmed(db, s.eventId, s.attendee)).toBe(1);
    expect(
      await repo.countConfirmedAndHeld(db, s.eventId, s.attendee, now),
    ).toBe(2);
    expect(await repo.countRegistrationsWithCoupon(db, s.couponId)).toBe(1);
    expect(
      await repo.countConfirmedByEventAndTier(db, [s.eventId], [s.attendee]),
    ).toEqual([{ eventId: s.eventId, tierId: s.attendee, count: 1 }]);
    expect(await repo.countByStatusAndAttendanceOfUser(db, "ann")).toEqual([
      { status: "confirmed", attendance: null, count: 2 },
    ]);
  });
});

describe("writing registrations", () => {
  it("changes status only from the expected one", async () => {
    const s = await seed();
    const confirm = () =>
      repo.updateRegistrationInStatus(db, s.cat, "awaiting_payment", {
        status: "confirmed",
      });

    expect((await confirm())?.id).toBe(s.cat);
    expect(await confirm()).toBeUndefined();
  });

  it("updates and deletes", async () => {
    const s = await seed();

    await repo.updateRegistration(db, s.bob, { notes: "Vegetarian" });
    expect((await repo.findRegistrationById(db, s.bob))?.notes).toBe(
      "Vegetarian",
    );

    expect((await repo.deleteRegistration(db, s.bob))?.id).toBe(s.bob);
    expect(await repo.findRegistrationById(db, s.bob)).toBeUndefined();
    expect(await repo.findRegistrationById(db, s.ann)).toBeDefined();
  });
});

describe("userHasRegistrationCondition", () => {
  it("counts a cancelled registration only when asked", async () => {
    await seed();
    const eventsOf = (userId: string, includeCancelled: boolean) =>
      db
        .select({ title: events.title })
        .from(events)
        .where(
          repo.userHasRegistrationCondition(db, userId, { includeCancelled }),
        );

    expect(await eventsOf("ann", false)).toEqual([{ title: "Gala" }]);
    expect(await eventsOf("eve", false)).toEqual([]);
    expect(await eventsOf("eve", true)).toEqual([{ title: "Gala" }]);
  });
});
