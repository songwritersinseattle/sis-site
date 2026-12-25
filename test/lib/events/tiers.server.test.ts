import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { eq } from "drizzle-orm";
import {
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  stubDbTransactions,
  db,
} from "~/test/db";
import {
  copyCategoryTierFieldsToEvent,
  copyCategoryTierFieldsToSeries,
  addCategoryTier,
  copySeriesTierFieldsToEvent,
  getEventTierFields,
  getEventTierFieldsForPairs,
  getEventTierFieldsForTiers,
  getSeriesTierFields,
  getSeriesTierFieldsForTiers,
  updateCategoryTiers,
} from "~/lib/events/tiers.server";
import {
  eventCategories,
  eventSeries,
  eventTierFields,
  events,
  registrationTierFields,
  registrationTiers,
  seriesTierFields,
} from "~/lib/db/schema";
import { eventTimes } from "~/test/events";

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

async function insertCategoryAndTier() {
  const [category] = await db
    .insert(eventCategories)
    .values({ name: "Showcase", slug: "showcase" })
    .returning({ id: eventCategories.id });
  const [tier] = await db
    .insert(registrationTiers)
    .values({
      categoryId: category.id,
      name: "Performer",
      slug: "performer",
      sortOrder: 0,
      requiresApproval: true,
    })
    .returning({ id: registrationTiers.id });
  await db.insert(registrationTierFields).values([
    {
      tierId: tier.id,
      slug: "artistName",
      sortOrder: 0,
      label: "Artist Name",
      role: "name",
    },
    {
      tierId: tier.id,
      slug: "email",
      sortOrder: 1,
      label: "Email",
      role: "email",
    },
  ]);
  return { categoryId: category.id, tierId: tier.id };
}

async function insertSeries(categoryId: number) {
  const [series] = await db
    .insert(eventSeries)
    .values({
      name: "Test Series",
      categoryId,
      startTime: "19:00:00",
      endTime: "21:00:00",
    })
    .returning({ id: eventSeries.id });
  return series.id;
}

async function insertEvent(opts: { seriesId?: number; categoryId?: number }) {
  const [event] = await db
    .insert(events)
    .values({
      seriesId: opts.seriesId ?? null,
      categoryId: opts.categoryId ?? null,
      originalDate: "2026-06-13",
      ...eventTimes({
        date: "2026-06-13",
        startTime: "19:00:00",
        endTime: "21:00:00",
      }),
      status: "scheduled",
    })
    .returning({ id: events.id });
  return event.id;
}

describe("copyCategoryTierFieldsToSeries", () => {
  it("copies the category's fields into the series' own list, preserving values", async () => {
    const { categoryId, tierId } = await insertCategoryAndTier();
    const seriesId = await insertSeries(categoryId);

    await copyCategoryTierFieldsToSeries(categoryId, seriesId);

    const fields = await getSeriesTierFields(seriesId, tierId);
    expect(fields.map((f) => f.slug)).toEqual(["artistName", "email"]);
    expect(fields[0]).toMatchObject({ label: "Artist Name", role: "name" });
  });

  it("does nothing for a tier with no category-level fields", async () => {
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
    const seriesId = await insertSeries(category.id);

    await copyCategoryTierFieldsToSeries(category.id, seriesId);

    expect(await getSeriesTierFields(seriesId, tier.id)).toEqual([]);
  });
});

describe("copySeriesTierFieldsToEvent", () => {
  it("copies the series' own fields into the event's own list", async () => {
    const { categoryId, tierId } = await insertCategoryAndTier();
    const seriesId = await insertSeries(categoryId);
    await copyCategoryTierFieldsToSeries(categoryId, seriesId);
    const eventId = await insertEvent({ seriesId });

    await copySeriesTierFieldsToEvent(seriesId, eventId);

    const fields = await getEventTierFields(eventId, tierId);
    expect(fields.map((f) => f.slug)).toEqual(["artistName", "email"]);
  });

  it("leaves an already-copied tier alone instead of duplicating it", async () => {
    const { categoryId, tierId } = await insertCategoryAndTier();
    const seriesId = await insertSeries(categoryId);
    await copyCategoryTierFieldsToSeries(categoryId, seriesId);
    const eventId = await insertEvent({ seriesId });
    await copySeriesTierFieldsToEvent(seriesId, eventId);

    // Simulate the event having since customized its own copy...
    await db.delete(eventTierFields).where(eq(eventTierFields.slug, "email"));

    // ...a second copy call (e.g. a reschedule racing this) must not
    // resurrect the deleted field or duplicate the remaining one.
    await copySeriesTierFieldsToEvent(seriesId, eventId);

    const fields = await getEventTierFields(eventId, tierId);
    expect(fields.map((f) => f.slug)).toEqual(["artistName"]);
  });
});

describe("copyCategoryTierFieldsToEvent", () => {
  it("copies the category's fields directly into a standalone event's own list", async () => {
    const { categoryId, tierId } = await insertCategoryAndTier();
    const eventId = await insertEvent({ categoryId });

    await copyCategoryTierFieldsToEvent(categoryId, eventId);

    const fields = await getEventTierFields(eventId, tierId);
    expect(fields.map((f) => f.slug)).toEqual(["artistName", "email"]);
  });
});

describe("getEventTierFieldsForTiers / getEventTierFieldsForPairs", () => {
  it("resolves each event's own fields independently, even for the same tier", async () => {
    const { categoryId, tierId } = await insertCategoryAndTier();
    const eventA = await insertEvent({ categoryId });
    const eventB = await insertEvent({ categoryId });
    await copyCategoryTierFieldsToEvent(categoryId, eventA);
    // eventB gets no copy — e.g. a one-off event a host cleared entirely.

    const byTier = await getEventTierFieldsForTiers(eventA, [tierId]);
    expect(byTier.get(tierId)?.map((f) => f.slug)).toEqual([
      "artistName",
      "email",
    ]);

    const byPair = await getEventTierFieldsForPairs([
      { eventId: eventA, tierId },
      { eventId: eventB, tierId },
    ]);
    expect(byPair.get(`${eventA}:${tierId}`)?.length).toBe(2);
    expect(byPair.get(`${eventB}:${tierId}`) ?? []).toEqual([]);
  });
});

describe("getSeriesTierFieldsForTiers", () => {
  it("batches fields for several tiers of one series", async () => {
    const { categoryId, tierId } = await insertCategoryAndTier();
    const [attendeeTier] = await db
      .insert(registrationTiers)
      .values({ categoryId, name: "Attendee", slug: "attendee", sortOrder: 1 })
      .returning({ id: registrationTiers.id });
    const seriesId = await insertSeries(categoryId);
    await db.insert(seriesTierFields).values([
      {
        seriesId,
        tierId,
        slug: "artistName",
        sortOrder: 0,
        label: "Artist Name",
      },
      {
        seriesId,
        tierId: attendeeTier.id,
        slug: "dietary",
        sortOrder: 2,
        label: "Dietary",
      },
    ]);

    const byTier = await getSeriesTierFieldsForTiers(seriesId, [
      tierId,
      attendeeTier.id,
    ]);

    expect(byTier.get(tierId)?.map((f) => f.slug)).toEqual(["artistName"]);
    expect(byTier.get(attendeeTier.id)?.map((f) => f.slug)).toEqual([
      "dietary",
    ]);
  });
});

describe("updateCategoryTiers", () => {
  async function insertTwoTiers() {
    const [category] = await db
      .insert(eventCategories)
      .values({ name: "Open Mic", slug: "open-mic" })
      .returning({ id: eventCategories.id });
    const [a, b] = await db
      .insert(registrationTiers)
      .values([
        { categoryId: category.id, name: "A", slug: "a", sortOrder: 0 },
        { categoryId: category.id, name: "B", slug: "b", sortOrder: 1 },
      ])
      .returning({ id: registrationTiers.id });
    return { a: a.id, b: b.id };
  }

  it("applies every tier's update", async () => {
    const { a, b } = await insertTwoTiers();

    await updateCategoryTiers([
      { tierId: a, values: { isPublic: false } },
      { tierId: b, values: { requiresApproval: true } },
    ]);

    const rows = await db.select().from(registrationTiers);
    expect(rows.find((r) => r.id === a)?.isPublic).toBe(false);
    expect(rows.find((r) => r.id === b)?.requiresApproval).toBe(true);
  });

  it("leaves every tier unchanged when a later update fails", async () => {
    const { a, b } = await insertTwoTiers();

    // (categoryId, slug) is unique, so the second update collides with the
    // first one's new slug.
    await expect(
      updateCategoryTiers([
        { tierId: a, values: { slug: "taken" } },
        { tierId: b, values: { slug: "taken" } },
      ]),
    ).rejects.toThrow(/registration_tiers/);

    const rows = await db.select().from(registrationTiers);
    expect(rows.find((r) => r.id === a)?.slug).toBe("a");
    expect(rows.find((r) => r.id === b)?.slug).toBe("b");
  });
});

describe("addCategoryTier", () => {
  it("appends each new tier after the existing ones", async () => {
    const [category] = await db
      .insert(eventCategories)
      .values({ name: "Open Mic", slug: "open-mic" })
      .returning({ id: eventCategories.id });
    const tier = (slug: string) => ({
      slug,
      name: slug,
      requiresApproval: false,
      isPublic: true,
    });

    await addCategoryTier(category.id, tier("a"));
    await addCategoryTier(category.id, tier("b"));
    await addCategoryTier(category.id, tier("c"));

    const rows = await db
      .select()
      .from(registrationTiers)
      .where(eq(registrationTiers.categoryId, category.id))
      .orderBy(registrationTiers.sortOrder);
    expect(rows.map((r) => [r.slug, r.sortOrder])).toEqual([
      ["a", 0],
      ["b", 1],
      ["c", 2],
    ]);
  });
});
