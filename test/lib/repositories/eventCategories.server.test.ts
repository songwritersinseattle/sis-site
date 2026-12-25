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
  deleteCategory,
  findCategoryById,
  findCategoryBySlug,
  insertCategory,
  listCategories,
  listCategoryOptions,
  updateCategory,
} from "~/lib/repositories/eventCategories.server";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

const insertBoth = async () => {
  const b = await insertCategory(db, { name: "Workshops", slug: "workshops" });
  const a = await insertCategory(db, { name: "Jams", slug: "jams" });
  return { a: a.id, b: b.id };
};

describe("eventCategories repository", () => {
  it("lists categories by name, whole or as picker options", async () => {
    const { a, b } = await insertBoth();

    expect((await listCategories(db)).map((c) => c.slug)).toEqual([
      "jams",
      "workshops",
    ]);
    expect(await listCategoryOptions(db)).toEqual([
      { id: a, name: "Jams" },
      { id: b, name: "Workshops" },
    ]);
  });

  it("finds by id and by slug", async () => {
    const { a } = await insertBoth();

    expect((await findCategoryById(db, a))?.name).toBe("Jams");
    expect((await findCategoryBySlug(db, "jams"))?.id).toBe(a);
    expect(await findCategoryBySlug(db, "missing")).toBeUndefined();
  });

  it("updates and deletes one category", async () => {
    const { a, b } = await insertBoth();

    await updateCategory(db, a, { name: "Song Circles" });
    expect((await findCategoryById(db, a))?.name).toBe("Song Circles");
    expect((await findCategoryById(db, b))?.name).toBe("Workshops");

    await deleteCategory(db, a);
    expect(await findCategoryById(db, a)).toBeUndefined();
    expect(await findCategoryById(db, b)).toBeDefined();
  });
});
