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
  stubDbTransactions,
  teardownDb,
  resetDb,
  rollbackDb,
  db,
  insertTestUser,
} from "~/test/db";
import {
  capacityKey,
  countHeldSpots,
  getConfirmedCounts,
  getEffectiveCapacities,
  getEffectiveTierRegistrationOpen,
  lockTierCapacity,
} from "~/lib/events/capacity.server";
import {
  eventCategories,
  eventSeries,
  eventTierSettings,
  events,
  registrationTiers,
  registrations,
  seriesTierDefaults,
} from "~/lib/db/schema";
import { eventTimes } from "~/test/events";

beforeAll(async () => {
  await setupDb();
  // lockTierCapacity's tests open transactions; without this they would commit
  stubDbTransactions();
});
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
    .values({ categoryId: category.id, name: "Performer", slug: "performer" })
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
  return { seriesId: series.id, tierId: tier.id, eventId: event.id };
}

describe("getEffectiveCapacities", () => {
  it("returns null (unlimited) when no rows exist anywhere", async () => {
    const { seriesId, tierId, eventId } = await insertFixtures();
    const result = await getEffectiveCapacities([
      { eventId, seriesId, tierId },
    ]);
    expect(result.get(capacityKey(eventId, tierId))).toBeNull();
  });

  it("falls back to the series default when no event row exists", async () => {
    const { seriesId, tierId, eventId } = await insertFixtures();
    await db
      .insert(seriesTierDefaults)
      .values({ seriesId, tierId, defaultCapacity: 8 });
    const result = await getEffectiveCapacities([
      { eventId, seriesId, tierId },
    ]);
    expect(result.get(capacityKey(eventId, tierId))).toBe(8);
  });

  it("prefers the event-level row over the series default", async () => {
    const { seriesId, tierId, eventId } = await insertFixtures();
    await db
      .insert(seriesTierDefaults)
      .values({ seriesId, tierId, defaultCapacity: 8 });
    await db.insert(eventTierSettings).values({ eventId, tierId, capacity: 3 });
    const result = await getEffectiveCapacities([
      { eventId, seriesId, tierId },
    ]);
    expect(result.get(capacityKey(eventId, tierId))).toBe(3);
  });

  it("treats an event-level row with null capacity as unlimited, overriding the series default", async () => {
    const { seriesId, tierId, eventId } = await insertFixtures();
    await db
      .insert(seriesTierDefaults)
      .values({ seriesId, tierId, defaultCapacity: 8 });
    await db
      .insert(eventTierSettings)
      .values({ eventId, tierId, capacity: null });
    const result = await getEffectiveCapacities([
      { eventId, seriesId, tierId },
    ]);
    expect(result.get(capacityKey(eventId, tierId))).toBeNull();
  });

  it("handles a null seriesId (standalone event)", async () => {
    const { tierId, eventId } = await insertFixtures();
    const result = await getEffectiveCapacities([
      { eventId, seriesId: null, tierId },
    ]);
    expect(result.get(capacityKey(eventId, tierId))).toBeNull();
  });

  it("returns an empty map for no pairs", async () => {
    const result = await getEffectiveCapacities([]);
    expect(result.size).toBe(0);
  });
});

describe("getConfirmedCounts", () => {
  it("counts only confirmed registrations, grouped by event and tier", async () => {
    const { tierId, eventId } = await insertFixtures();
    await db.insert(registrations).values([
      { eventId, tierId, userId: await insertTestUser(), status: "confirmed" },
      { eventId, tierId, userId: await insertTestUser(), status: "confirmed" },
      { eventId, tierId, userId: await insertTestUser(), status: "waitlisted" },
      { eventId, tierId, userId: await insertTestUser(), status: "cancelled" },
    ]);
    const result = await getConfirmedCounts([eventId], [tierId]);
    expect(result.get(capacityKey(eventId, tierId))).toBe(2);
  });

  it("returns an empty map for empty inputs", async () => {
    expect((await getConfirmedCounts([], [1])).size).toBe(0);
    expect((await getConfirmedCounts([1], [])).size).toBe(0);
  });
});

describe("getEffectiveTierRegistrationOpen", () => {
  it("defaults to open when no event_tier_settings row exists", async () => {
    const { tierId, eventId } = await insertFixtures();
    expect(await getEffectiveTierRegistrationOpen(eventId, tierId)).toBe(true);
  });

  it("returns false when the row marks the tier closed", async () => {
    const { tierId, eventId } = await insertFixtures();
    await db
      .insert(eventTierSettings)
      .values({ eventId, tierId, registrationOpen: false });
    expect(await getEffectiveTierRegistrationOpen(eventId, tierId)).toBe(false);
  });

  it("returns true when the row exists but leaves registrationOpen at its default", async () => {
    const { tierId, eventId } = await insertFixtures();
    await db.insert(eventTierSettings).values({ eventId, tierId, capacity: 5 });
    expect(await getEffectiveTierRegistrationOpen(eventId, tierId)).toBe(true);
  });
});

describe("countHeldSpots", () => {
  async function insertRegistration(
    eventId: number,
    tierId: number,
    values: Partial<typeof registrations.$inferInsert>,
  ) {
    const userId = await insertTestUser();
    await db
      .insert(registrations)
      .values({ eventId, tierId, userId, status: "confirmed", ...values });
  }

  it("counts confirmed registrations and live holds, but not expired holds, waitlisted or cancelled ones", async () => {
    const { eventId, tierId } = await insertFixtures();
    const now = new Date("2026-06-13T12:00:00Z");
    const later = new Date(now.getTime() + 60_000);
    const earlier = new Date(now.getTime() - 60_000);
    await insertRegistration(eventId, tierId, {});
    await insertRegistration(eventId, tierId, {
      status: "awaiting_payment",
      expiresAt: later,
    });
    await insertRegistration(eventId, tierId, {
      status: "awaiting_payment",
      expiresAt: earlier,
    });
    await insertRegistration(eventId, tierId, {
      status: "waitlisted",
    });
    await insertRegistration(eventId, tierId, {
      status: "cancelled",
    });

    expect(await countHeldSpots(eventId, tierId, now)).toBe(2);
  });

  it("only counts the given event and tier", async () => {
    const { eventId, tierId } = await insertFixtures();
    await insertRegistration(eventId, tierId, {});

    expect(await countHeldSpots(eventId, tierId + 1, new Date())).toBe(0);
    expect(await countHeldSpots(eventId + 1, tierId, new Date())).toBe(0);
  });
});

describe("lockTierCapacity", () => {
  it("can be taken repeatedly by the same transaction", async () => {
    const { eventId, tierId } = await insertFixtures();

    await expect(
      db.transaction(async (tx) => {
        await lockTierCapacity(eventId, tierId, tx);
        await lockTierCapacity(eventId, tierId, tx);
      }),
    ).resolves.toBeUndefined();
  });
});
