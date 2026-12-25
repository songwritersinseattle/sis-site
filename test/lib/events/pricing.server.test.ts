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
import { capacityKey } from "~/lib/events/capacity.server";
import {
  getEffectiveTierPrice,
  getEffectiveTierPrices,
} from "~/lib/events/pricing.server";
import {
  eventCategories,
  eventSeries,
  eventTierSettings,
  events,
  registrationTiers,
  seriesTierDefaults,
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
  return { seriesId: series.id, tierId: tier.id, eventId: event.id };
}

describe("getEffectiveTierPrices", () => {
  it("returns null (free) when no rows exist anywhere", async () => {
    const { seriesId, tierId, eventId } = await insertFixtures();
    const result = await getEffectiveTierPrices([
      { eventId, seriesId, tierId },
    ]);
    expect(result.get(capacityKey(eventId, tierId))).toBeNull();
  });

  it("falls back to the series default when no event row exists", async () => {
    const { seriesId, tierId, eventId } = await insertFixtures();
    await db
      .insert(seriesTierDefaults)
      .values({ seriesId, tierId, defaultPrice: 2000 });
    const result = await getEffectiveTierPrices([
      { eventId, seriesId, tierId },
    ]);
    expect(result.get(capacityKey(eventId, tierId))).toBe(2000);
  });

  it("prefers the event-level row over the series default", async () => {
    const { seriesId, tierId, eventId } = await insertFixtures();
    await db
      .insert(seriesTierDefaults)
      .values({ seriesId, tierId, defaultPrice: 2000 });
    await db.insert(eventTierSettings).values({ eventId, tierId, price: 500 });
    const result = await getEffectiveTierPrices([
      { eventId, seriesId, tierId },
    ]);
    expect(result.get(capacityKey(eventId, tierId))).toBe(500);
  });

  it("treats an event-level row with a real 0 price as free, overriding the series default", async () => {
    const { seriesId, tierId, eventId } = await insertFixtures();
    await db
      .insert(seriesTierDefaults)
      .values({ seriesId, tierId, defaultPrice: 2000 });
    await db.insert(eventTierSettings).values({ eventId, tierId, price: 0 });
    const result = await getEffectiveTierPrices([
      { eventId, seriesId, tierId },
    ]);
    expect(result.get(capacityKey(eventId, tierId))).toBe(0);
  });

  it("falls through to the series default when the event-level row's price is null, unlike capacity's null-wins semantics", async () => {
    const { seriesId, tierId, eventId } = await insertFixtures();
    await db
      .insert(seriesTierDefaults)
      .values({ seriesId, tierId, defaultPrice: 2000 });
    // This row exists for some other reason (e.g. capacity), price untouched.
    await db
      .insert(eventTierSettings)
      .values({ eventId, tierId, capacity: 10, price: null });
    const result = await getEffectiveTierPrices([
      { eventId, seriesId, tierId },
    ]);
    expect(result.get(capacityKey(eventId, tierId))).toBe(2000);
  });

  it("handles a null seriesId (standalone event)", async () => {
    const { tierId, eventId } = await insertFixtures();
    const result = await getEffectiveTierPrices([
      { eventId, seriesId: null, tierId },
    ]);
    expect(result.get(capacityKey(eventId, tierId))).toBeNull();
  });

  it("returns an empty map for no pairs", async () => {
    const result = await getEffectiveTierPrices([]);
    expect(result.size).toBe(0);
  });
});

describe("getEffectiveTierPrice", () => {
  it("wraps getEffectiveTierPrices for a single pair", async () => {
    const { seriesId, tierId, eventId } = await insertFixtures();
    await db
      .insert(seriesTierDefaults)
      .values({ seriesId, tierId, defaultPrice: 1500 });
    expect(await getEffectiveTierPrice(eventId, tierId, seriesId)).toBe(1500);
  });
});
