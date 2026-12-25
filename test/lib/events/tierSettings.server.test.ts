import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { and, eq } from "drizzle-orm";
import {
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  stubDbTransactions,
  db,
} from "~/test/db";
import {
  addEventTierField,
  clearEventTierCapacity,
  getEventTierSettings,
  getSeriesPerformerCapacity,
  getSeriesTierSettings,
  setEventTierCapacity,
  setEventTierPrice,
  setEventTierRegistrationOpen,
  setSeriesTierCapacity,
  setSeriesTierPrice,
} from "~/lib/events/tierSettings.server";
import {
  eventCategories,
  eventSeries,
  eventTierFields,
  eventTierSettings,
  events,
  registrationTiers,
  registrations,
  seriesTierDefaults,
  user,
} from "~/lib/db/schema";
import { eventTimes } from "~/test/events";

beforeAll(async () => {
  await setupDb();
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
  const [performerTier] = await db
    .insert(registrationTiers)
    .values({
      categoryId: category.id,
      name: "Performer",
      slug: "performer",
      requiresApproval: true,
      sortOrder: 0,
    })
    .returning({ id: registrationTiers.id });
  const [attendeeTier] = await db
    .insert(registrationTiers)
    .values({
      categoryId: category.id,
      name: "Attendee",
      slug: "attendee",
      sortOrder: 1,
    })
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
  return {
    categoryId: category.id,
    performerTierId: performerTier.id,
    attendeeTierId: attendeeTier.id,
    seriesId: series.id,
    eventId: event.id,
  };
}

async function findOverride(eventId: number, tierId: number) {
  return db.query.eventTierSettings.findFirst({
    where: and(
      eq(eventTierSettings.eventId, eventId),
      eq(eventTierSettings.tierId, tierId),
    ),
  });
}

async function findSeriesDefault(seriesId: number, tierId: number) {
  return db.query.seriesTierDefaults.findFirst({
    where: and(
      eq(seriesTierDefaults.seriesId, seriesId),
      eq(seriesTierDefaults.tierId, tierId),
    ),
  });
}

describe("getEventTierSettings", () => {
  it("returns every tier of the category in sortOrder, including non-public ones", async () => {
    const { categoryId, eventId, seriesId } = await insertFixtures();
    await db.insert(registrationTiers).values({
      categoryId,
      name: "Volunteer",
      slug: "volunteer",
      isPublic: false,
      sortOrder: 2,
    });

    const result = await getEventTierSettings(eventId, seriesId, categoryId);

    expect(result.map((t) => t.name)).toStrictEqual([
      "Performer",
      "Attendee",
      "Volunteer",
    ]);
    expect(result.map((t) => t.isPublic)).toStrictEqual([true, true, false]);
  });

  it("returns an empty list for an event with no category", async () => {
    const { eventId, seriesId } = await insertFixtures();
    expect(await getEventTierSettings(eventId, seriesId, null)).toStrictEqual(
      [],
    );
  });

  it("reports no override and unlimited capacity when nothing is configured", async () => {
    const { categoryId, eventId, seriesId } = await insertFixtures();

    const [performer] = await getEventTierSettings(
      eventId,
      seriesId,
      categoryId,
    );

    expect(performer.override).toBeNull();
    expect(performer.seriesDefaultCapacity).toBeNull();
    expect(performer.effectiveCapacity).toBeNull();
    expect(performer.confirmedCount).toBe(0);
  });

  it("surfaces the inherited series default as the effective capacity", async () => {
    const { categoryId, eventId, seriesId, performerTierId } =
      await insertFixtures();
    await db
      .insert(seriesTierDefaults)
      .values({ seriesId, tierId: performerTierId, defaultCapacity: 8 });

    const [performer] = await getEventTierSettings(
      eventId,
      seriesId,
      categoryId,
    );

    expect(performer.override).toBeNull();
    expect(performer.seriesDefaultCapacity).toBe(8);
    expect(performer.effectiveCapacity).toBe(8);
  });

  it("distinguishes an explicit unlimited override from having no override", async () => {
    const { categoryId, eventId, seriesId, performerTierId } =
      await insertFixtures();
    await db
      .insert(seriesTierDefaults)
      .values({ seriesId, tierId: performerTierId, defaultCapacity: 8 });
    await db
      .insert(eventTierSettings)
      .values({ eventId, tierId: performerTierId, capacity: null });

    const [performer, attendee] = await getEventTierSettings(
      eventId,
      seriesId,
      categoryId,
    );

    expect(performer.override).toStrictEqual({
      capacity: null,
      registrationOpen: true,
      price: null,
    });
    expect(performer.seriesDefaultCapacity).toBe(8);
    expect(performer.effectiveCapacity).toBeNull();
    expect(attendee.override).toBeNull();
  });

  it("reports effectiveRegistrationOpen from the override, defaulting to open", async () => {
    const { categoryId, eventId, seriesId, performerTierId } =
      await insertFixtures();
    await db
      .insert(eventTierSettings)
      .values({ eventId, tierId: performerTierId, registrationOpen: false });

    const [performer, attendee] = await getEventTierSettings(
      eventId,
      seriesId,
      categoryId,
    );

    expect(performer.effectiveRegistrationOpen).toBe(false);
    expect(attendee.effectiveRegistrationOpen).toBe(true);
  });

  it("counts only confirmed registrations, per tier", async () => {
    const { categoryId, eventId, seriesId, performerTierId, attendeeTierId } =
      await insertFixtures();
    await db.insert(user).values([
      { id: "u1", email: "u1@example.com", name: "One" },
      { id: "u2", email: "u2@example.com", name: "Two" },
    ]);
    await db.insert(registrations).values([
      { eventId, tierId: attendeeTierId, userId: "u1", status: "confirmed" },
      { eventId, tierId: attendeeTierId, userId: "u2", status: "waitlisted" },
    ]);

    const settings = await getEventTierSettings(eventId, seriesId, categoryId);

    expect(
      settings.find((t) => t.tierId === attendeeTierId)!.confirmedCount,
    ).toBe(1);
    expect(
      settings.find((t) => t.tierId === performerTierId)!.confirmedCount,
    ).toBe(0);
  });

  it("reports no price override and a free effective price when nothing is configured", async () => {
    const { categoryId, eventId, seriesId } = await insertFixtures();

    const [performer] = await getEventTierSettings(
      eventId,
      seriesId,
      categoryId,
    );

    expect(performer.override).toBeNull();
    expect(performer.seriesDefaultPrice).toBeNull();
    expect(performer.effectivePrice).toBeNull();
  });

  it("surfaces the inherited series default as the effective price", async () => {
    const { categoryId, eventId, seriesId, attendeeTierId } =
      await insertFixtures();
    await db
      .insert(seriesTierDefaults)
      .values({ seriesId, tierId: attendeeTierId, defaultPrice: 1500 });

    const [, attendee] = await getEventTierSettings(
      eventId,
      seriesId,
      categoryId,
    );

    expect(attendee.override).toBeNull();
    expect(attendee.seriesDefaultPrice).toBe(1500);
    expect(attendee.effectivePrice).toBe(1500);
  });

  it("falls through a null override price to the series default rather than treating it as free", async () => {
    const { categoryId, eventId, seriesId, attendeeTierId } =
      await insertFixtures();
    await db
      .insert(seriesTierDefaults)
      .values({ seriesId, tierId: attendeeTierId, defaultPrice: 1500 });
    // A row exists for capacity reasons unrelated to pricing.
    await db
      .insert(eventTierSettings)
      .values({ eventId, tierId: attendeeTierId, capacity: 20 });

    const [, attendee] = await getEventTierSettings(
      eventId,
      seriesId,
      categoryId,
    );

    expect(attendee.override).toStrictEqual({
      capacity: 20,
      registrationOpen: true,
      price: null,
    });
    expect(attendee.effectivePrice).toBe(1500);
  });

  it("resolves a standalone event's tiers from its own category, with no series default", async () => {
    const { categoryId, performerTierId } = await insertFixtures();
    const [standalone] = await db
      .insert(events)
      .values({
        categoryId,
        originalDate: "2026-07-04",
        ...eventTimes({
          date: "2026-07-04",
          startTime: "19:00:00",
          endTime: "21:00:00",
        }),
      })
      .returning({ id: events.id });
    await db
      .insert(eventTierSettings)
      .values({ eventId: standalone.id, tierId: performerTierId, capacity: 5 });

    const [performer] = await getEventTierSettings(
      standalone.id,
      null,
      categoryId,
    );

    expect(performer.override).toStrictEqual({
      capacity: 5,
      registrationOpen: true,
      price: null,
    });
    expect(performer.seriesDefaultCapacity).toBeNull();
    expect(performer.effectiveCapacity).toBe(5);
  });
});

describe("setEventTierCapacity", () => {
  it("creates an override row", async () => {
    const { eventId, attendeeTierId } = await insertFixtures();

    await setEventTierCapacity(eventId, attendeeTierId, 20);

    expect(await findOverride(eventId, attendeeTierId)).toMatchObject({
      capacity: 20,
      registrationOpen: true,
    });
  });

  it("stores an explicit unlimited override rather than deleting the row", async () => {
    const { eventId, attendeeTierId } = await insertFixtures();
    await setEventTierCapacity(eventId, attendeeTierId, 20);

    await setEventTierCapacity(eventId, attendeeTierId, null);

    expect(await findOverride(eventId, attendeeTierId)).toMatchObject({
      capacity: null,
    });
  });

  it("leaves an existing registrationOpen value alone when updating capacity", async () => {
    const { eventId, attendeeTierId } = await insertFixtures();
    await db.insert(eventTierSettings).values({
      eventId,
      tierId: attendeeTierId,
      capacity: 10,
      registrationOpen: false,
    });

    await setEventTierCapacity(eventId, attendeeTierId, 30);

    expect(await findOverride(eventId, attendeeTierId)).toMatchObject({
      capacity: 30,
      registrationOpen: false,
    });
  });
});

describe("clearEventTierCapacity", () => {
  it("deletes the override row so the series default applies again", async () => {
    const { categoryId, eventId, seriesId, performerTierId } =
      await insertFixtures();
    await db
      .insert(seriesTierDefaults)
      .values({ seriesId, tierId: performerTierId, defaultCapacity: 8 });
    await setEventTierCapacity(eventId, performerTierId, 3);

    await clearEventTierCapacity(eventId, performerTierId);

    expect(await findOverride(eventId, performerTierId)).toBeUndefined();
    const [performer] = await getEventTierSettings(
      eventId,
      seriesId,
      categoryId,
    );
    expect(performer.effectiveCapacity).toBe(8);
  });

  it("is a no-op when there is no override to clear", async () => {
    const { eventId, attendeeTierId } = await insertFixtures();

    await expect(
      clearEventTierCapacity(eventId, attendeeTierId),
    ).resolves.toStrictEqual({ ok: true });
  });

  it("keeps the row (nulling capacity) instead of deleting it when the tier is closed", async () => {
    const { eventId, attendeeTierId } = await insertFixtures();
    await setEventTierCapacity(eventId, attendeeTierId, 10);
    await setEventTierRegistrationOpen(eventId, attendeeTierId, false, null);

    await clearEventTierCapacity(eventId, attendeeTierId);

    expect(await findOverride(eventId, attendeeTierId)).toMatchObject({
      capacity: null,
      registrationOpen: false,
    });
  });
});

describe("setEventTierRegistrationOpen", () => {
  it("creates a row closing registration, snapshotting unlimited capacity", async () => {
    const { eventId, attendeeTierId } = await insertFixtures();

    await setEventTierRegistrationOpen(eventId, attendeeTierId, false, null);

    expect(await findOverride(eventId, attendeeTierId)).toMatchObject({
      capacity: null,
      registrationOpen: false,
    });
  });

  it("snapshots the inherited series default capacity onto a fresh row", async () => {
    const { eventId, seriesId, attendeeTierId } = await insertFixtures();
    await db
      .insert(seriesTierDefaults)
      .values({ seriesId, tierId: attendeeTierId, defaultCapacity: 8 });

    await setEventTierRegistrationOpen(
      eventId,
      attendeeTierId,
      false,
      seriesId,
    );

    expect(await findOverride(eventId, attendeeTierId)).toMatchObject({
      capacity: 8,
      registrationOpen: false,
    });
  });

  it("leaves an existing capacity override alone when just reopening", async () => {
    const { eventId, attendeeTierId } = await insertFixtures();
    await setEventTierCapacity(eventId, attendeeTierId, 15);
    await setEventTierRegistrationOpen(eventId, attendeeTierId, false, null);

    await setEventTierRegistrationOpen(eventId, attendeeTierId, true, null);

    expect(await findOverride(eventId, attendeeTierId)).toMatchObject({
      capacity: 15,
      registrationOpen: true,
    });
  });
});

describe("setEventTierPrice", () => {
  it("creates an override row", async () => {
    const { eventId, attendeeTierId } = await insertFixtures();

    await setEventTierPrice(eventId, attendeeTierId, 2000, null);

    expect(await findOverride(eventId, attendeeTierId)).toMatchObject({
      price: 2000,
      capacity: null,
    });
  });

  it("stores an explicit free (zero) price rather than treating it as inherit", async () => {
    const { categoryId, eventId, seriesId, attendeeTierId } =
      await insertFixtures();
    await db
      .insert(seriesTierDefaults)
      .values({ seriesId, tierId: attendeeTierId, defaultPrice: 1500 });

    await setEventTierPrice(eventId, attendeeTierId, 0, seriesId);

    expect(await findOverride(eventId, attendeeTierId)).toMatchObject({
      price: 0,
    });
    const [, attendee] = await getEventTierSettings(
      eventId,
      seriesId,
      categoryId,
    );
    expect(attendee.effectivePrice).toBe(0);
  });

  it("clears the override back to inherit with a null price", async () => {
    const { eventId, attendeeTierId } = await insertFixtures();
    await setEventTierPrice(eventId, attendeeTierId, 2000, null);

    await setEventTierPrice(eventId, attendeeTierId, null, null);

    expect(await findOverride(eventId, attendeeTierId)).toMatchObject({
      price: null,
    });
  });

  it("snapshots the inherited series default capacity onto a fresh row, rather than implicitly overriding it unlimited", async () => {
    const { eventId, seriesId, attendeeTierId } = await insertFixtures();
    await db
      .insert(seriesTierDefaults)
      .values({ seriesId, tierId: attendeeTierId, defaultCapacity: 8 });

    await setEventTierPrice(eventId, attendeeTierId, 2000, seriesId);

    expect(await findOverride(eventId, attendeeTierId)).toMatchObject({
      capacity: 8,
      price: 2000,
    });
  });

  it("leaves an existing capacity override alone when just setting price", async () => {
    const { eventId, attendeeTierId } = await insertFixtures();
    await setEventTierCapacity(eventId, attendeeTierId, 15);

    await setEventTierPrice(eventId, attendeeTierId, 2000, null);

    expect(await findOverride(eventId, attendeeTierId)).toMatchObject({
      capacity: 15,
      price: 2000,
    });
  });
});

describe("getSeriesPerformerCapacity", () => {
  it("returns the series default for the performer tier", async () => {
    const { seriesId, performerTierId } = await insertFixtures();
    await db
      .insert(seriesTierDefaults)
      .values({ seriesId, tierId: performerTierId, defaultCapacity: 8 });

    expect(await getSeriesPerformerCapacity(seriesId)).toBe(8);
  });

  it("returns null when the series has no default for its performer tier", async () => {
    const { seriesId } = await insertFixtures();

    expect(await getSeriesPerformerCapacity(seriesId)).toBeNull();
  });

  // Another tier's default must not be mistaken for the performer one.
  it("ignores defaults belonging to other tiers", async () => {
    const { seriesId, attendeeTierId } = await insertFixtures();
    await db
      .insert(seriesTierDefaults)
      .values({ seriesId, tierId: attendeeTierId, defaultCapacity: 40 });

    expect(await getSeriesPerformerCapacity(seriesId)).toBeNull();
  });

  it("returns null when the series' category has no performer tier", async () => {
    const [category] = await db
      .insert(eventCategories)
      .values({ name: "Workshop", slug: "workshop" })
      .returning({ id: eventCategories.id });
    const [series] = await db
      .insert(eventSeries)
      .values({
        name: "Workshops",
        categoryId: category.id,
        startTime: "19:00:00",
        endTime: "21:00:00",
      })
      .returning({ id: eventSeries.id });

    expect(await getSeriesPerformerCapacity(series.id)).toBeNull();
  });
});

describe("getSeriesTierSettings", () => {
  it("returns every tier of the category, in sortOrder, with its default", async () => {
    const { categoryId, seriesId, performerTierId, attendeeTierId } =
      await insertFixtures();
    await db.insert(seriesTierDefaults).values({
      seriesId,
      tierId: performerTierId,
      defaultCapacity: 8,
      defaultPrice: 500,
    });

    const settings = await getSeriesTierSettings(seriesId, categoryId);

    expect(settings).toMatchObject([
      {
        tierId: performerTierId,
        name: "Performer",
        requiresApproval: true,
        defaultCapacity: 8,
        defaultPrice: 500,
      },
      {
        tierId: attendeeTierId,
        name: "Attendee",
        requiresApproval: false,
        defaultCapacity: null,
        defaultPrice: null,
      },
    ]);
  });

  it("returns an empty list for a category with no tiers", async () => {
    const [category] = await db
      .insert(eventCategories)
      .values({ name: "Workshop", slug: "workshop" })
      .returning({ id: eventCategories.id });
    const [series] = await db
      .insert(eventSeries)
      .values({
        name: "Workshops",
        categoryId: category.id,
        startTime: "19:00:00",
        endTime: "21:00:00",
      })
      .returning({ id: eventSeries.id });

    expect(await getSeriesTierSettings(series.id, category.id)).toStrictEqual(
      [],
    );
  });

  it("returns an empty list when the series has no category", async () => {
    const { seriesId } = await insertFixtures();

    expect(await getSeriesTierSettings(seriesId, null)).toStrictEqual([]);
  });
});

describe("setSeriesTierCapacity", () => {
  it("creates a default-capacity row for a tier with no default yet", async () => {
    const { seriesId, attendeeTierId } = await insertFixtures();

    await setSeriesTierCapacity(seriesId, attendeeTierId, 40);

    expect(await findSeriesDefault(seriesId, attendeeTierId)).toMatchObject({
      defaultCapacity: 40,
    });
  });

  it("works for a tier other than the one named Performer", async () => {
    const { categoryId, seriesId, attendeeTierId } = await insertFixtures();

    await setSeriesTierCapacity(seriesId, attendeeTierId, 40);

    const [, attendee] = await getSeriesTierSettings(seriesId, categoryId);
    expect(attendee).toMatchObject({
      tierId: attendeeTierId,
      defaultCapacity: 40,
    });
  });

  it("stores an explicit null as unlimited rather than leaving a stale row value", async () => {
    const { seriesId, attendeeTierId } = await insertFixtures();
    await setSeriesTierCapacity(seriesId, attendeeTierId, 40);

    await setSeriesTierCapacity(seriesId, attendeeTierId, null);

    expect(await findSeriesDefault(seriesId, attendeeTierId)).toMatchObject({
      defaultCapacity: null,
    });
  });

  it("leaves an existing defaultPrice on the row alone", async () => {
    const { seriesId, attendeeTierId } = await insertFixtures();
    await db.insert(seriesTierDefaults).values({
      seriesId,
      tierId: attendeeTierId,
      defaultCapacity: 10,
      defaultPrice: 1500,
    });

    await setSeriesTierCapacity(seriesId, attendeeTierId, 30);

    expect(await findSeriesDefault(seriesId, attendeeTierId)).toMatchObject({
      defaultCapacity: 30,
      defaultPrice: 1500,
    });
  });
});

describe("setSeriesTierPrice", () => {
  it("creates a default-price row for a tier with no default yet", async () => {
    const { seriesId, attendeeTierId } = await insertFixtures();

    await setSeriesTierPrice(seriesId, attendeeTierId, 1200);

    expect(await findSeriesDefault(seriesId, attendeeTierId)).toMatchObject({
      defaultPrice: 1200,
    });
  });

  it("stores an explicit null as free", async () => {
    const { seriesId, attendeeTierId } = await insertFixtures();
    await setSeriesTierPrice(seriesId, attendeeTierId, 1200);

    await setSeriesTierPrice(seriesId, attendeeTierId, null);

    expect(await findSeriesDefault(seriesId, attendeeTierId)).toMatchObject({
      defaultPrice: null,
    });
  });

  it("leaves an existing defaultCapacity on the row alone", async () => {
    const { seriesId, attendeeTierId } = await insertFixtures();
    await db.insert(seriesTierDefaults).values({
      seriesId,
      tierId: attendeeTierId,
      defaultCapacity: 25,
      defaultPrice: 0,
    });

    await setSeriesTierPrice(seriesId, attendeeTierId, 1500);

    expect(await findSeriesDefault(seriesId, attendeeTierId)).toMatchObject({
      defaultCapacity: 25,
      defaultPrice: 1500,
    });
  });
});

describe("addEventTierField", () => {
  const field = (label: string) => ({
    label,
    description: null,
    fieldType: "text" as const,
    role: null,
    required: false,
  });

  it("appends each new field after the tier's existing ones, independently per tier", async () => {
    const { eventId, performerTierId, attendeeTierId } = await insertFixtures();

    await addEventTierField(eventId, performerTierId, field("First"));
    await addEventTierField(eventId, performerTierId, field("Second"));
    await addEventTierField(eventId, attendeeTierId, field("Other"));

    const rows = await db
      .select()
      .from(eventTierFields)
      .where(eq(eventTierFields.eventId, eventId))
      .orderBy(eventTierFields.tierId, eventTierFields.sortOrder);
    expect(rows.map((r) => [r.tierId, r.slug, r.sortOrder])).toEqual([
      [performerTierId, "first", 0],
      [performerTierId, "second", 1],
      [attendeeTierId, "other", 0],
    ]);
  });
});
