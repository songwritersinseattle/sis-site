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
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";
import {
  eventCategories,
  eventSeries,
  registrationTiers,
} from "~/lib/db/schema";
import {
  deleteSeries,
  findOtherSeriesBySlug,
  findPublicSeriesBySlug,
  findSeriesById,
  insertSeries,
  listActivePublicSeriesWithCategoryName,
  listSeriesOptions,
  listSeriesTiersBySlug,
  listSeriesWhere,
  listSeriesWithCategoryName,
  updateSeries,
} from "~/lib/repositories/eventSeries.server";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

/** "Jams" is public and active; "Circles" is private; "Archive" is inactive. */
async function seed() {
  const [category] = await db
    .insert(eventCategories)
    .values({ name: "Showcase", slug: "showcase" })
    .returning();
  const insert = (
    name: string,
    values: { isPublic?: boolean; isActive?: boolean },
  ) =>
    insertSeries(db, {
      name,
      slug: name.toLowerCase(),
      categoryId: category.id,
      startTime: "19:00:00",
      endTime: "21:00:00",
      ...values,
    });
  const jams = await insert("Jams", { isPublic: true, isActive: true });
  const circles = await insert("Circles", { isPublic: false, isActive: true });
  const archive = await insert("Archive", { isPublic: true, isActive: false });
  return {
    categoryId: category.id,
    jams: jams.id,
    circles: circles.id,
    archive: archive.id,
  };
}

describe("finding series", () => {
  it("finds by id", async () => {
    const s = await seed();

    expect((await findSeriesById(db, s.jams))?.name).toBe("Jams");
    expect(await findSeriesById(db, -1)).toBeUndefined();
  });

  it("finds by slug only when public", async () => {
    const s = await seed();

    expect((await findPublicSeriesBySlug(db, "jams"))?.id).toBe(s.jams);
    expect(await findPublicSeriesBySlug(db, "circles")).toBeUndefined();
  });

  it("finds a clashing slug only on another series", async () => {
    const s = await seed();

    expect((await findOtherSeriesBySlug(db, "jams", s.circles))?.id).toBe(
      s.jams,
    );
    expect(await findOtherSeriesBySlug(db, "jams", s.jams)).toBeUndefined();
  });
});

describe("listing series", () => {
  it("lists those matching a condition", async () => {
    const s = await seed();

    const rows = await listSeriesWhere(db, eq(eventSeries.id, s.circles));

    expect(rows.map((r) => r.id)).toEqual([s.circles]);
    expect(await listSeriesWhere(db, undefined)).toHaveLength(3);
  });

  it("lists by name with the category's name", async () => {
    await seed();

    const all = await listSeriesWithCategoryName(db);
    const listed = await listActivePublicSeriesWithCategoryName(db);

    expect(all.map((r) => r.name)).toEqual(["Archive", "Circles", "Jams"]);
    expect(all[0].category).toEqual({ name: "Showcase" });
    expect(listed.map((r) => r.name)).toEqual(["Jams"]);
  });

  it("lists picker options by name", async () => {
    const s = await seed();

    expect(await listSeriesOptions(db)).toEqual([
      { id: s.archive, name: "Archive" },
      { id: s.circles, name: "Circles" },
      { id: s.jams, name: "Jams" },
    ]);
  });

  it("pairs each series with its category's tier of a slug", async () => {
    const s = await seed();
    await db.insert(registrationTiers).values({
      categoryId: s.categoryId,
      name: "Performer",
      slug: "performer",
    });

    const rows = await listSeriesTiersBySlug(db, [s.jams], "performer");

    expect(rows).toEqual([
      {
        seriesId: s.jams,
        tier: expect.objectContaining({ name: "Performer" }),
      },
    ]);
    expect(await listSeriesTiersBySlug(db, [s.jams], "host")).toEqual([]);
  });
});

describe("writing series", () => {
  it("updates and deletes one series", async () => {
    const s = await seed();

    await updateSeries(db, s.jams, { name: "Open Jams" });
    expect((await findSeriesById(db, s.jams))?.name).toBe("Open Jams");
    expect((await findSeriesById(db, s.circles))?.name).toBe("Circles");

    await deleteSeries(db, s.jams);
    expect(await findSeriesById(db, s.jams)).toBeUndefined();
    expect(await findSeriesById(db, s.circles)).toBeDefined();
  });
});
