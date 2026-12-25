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
  ClassifiedCategoryInUseError,
  ClassifiedCategoryListChangedError,
  ClassifiedCategoryNameTakenError,
  createClassifiedCategory,
  deleteClassifiedCategory,
  listClassifiedCategoriesWithAdCounts,
  reorderClassifiedCategories,
  updateClassifiedCategory,
} from "~/lib/classifiedCategories.server";
import { classifiedAds, classifiedCategories } from "~/lib/db/schema";
import {
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  stubDbTransactions,
  db,
  insertTestUser,
} from "~/test/db";

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

async function insertAd(categoryId: number) {
  const posterId = await insertTestUser();
  await db.insert(classifiedAds).values({
    posterId,
    title: "Ad",
    description: "Text",
    categoryId,
  });
}

describe("createClassifiedCategory", () => {
  it("appends after the existing categories by default", async () => {
    await createClassifiedCategory({ name: "Gear" }, db);
    await createClassifiedCategory({ name: "Lessons" }, db);
    const rows = await listClassifiedCategoriesWithAdCounts(db);
    expect(rows.map((r) => [r.name, r.sortOrder])).toEqual([
      ["Gear", 0],
      ["Lessons", 1],
    ]);
  });

  it("rejects a duplicate name with a typed error", async () => {
    await createClassifiedCategory({ name: "Gear" }, db);
    await expect(
      createClassifiedCategory({ name: "Gear" }, db),
    ).rejects.toBeInstanceOf(ClassifiedCategoryNameTakenError);
  });
});

describe("updateClassifiedCategory", () => {
  it("renames", async () => {
    const { id } = await createClassifiedCategory({ name: "Gear" }, db);
    await updateClassifiedCategory(id, { name: "Equipment" }, db);
    const [row] = await db.select().from(classifiedCategories);
    expect(row).toMatchObject({ name: "Equipment", sortOrder: 0 });
  });

  it("rejects renaming onto another category's name", async () => {
    await createClassifiedCategory({ name: "Gear" }, db);
    const { id } = await createClassifiedCategory({ name: "Lessons" }, db);
    await expect(
      updateClassifiedCategory(id, { name: "Gear" }, db),
    ).rejects.toBeInstanceOf(ClassifiedCategoryNameTakenError);
  });
});

describe("reorderClassifiedCategories", () => {
  async function names() {
    return (await listClassifiedCategoriesWithAdCounts(db)).map((r) => r.name);
  }

  it("renumbers the categories into the given order", async () => {
    const gear = await createClassifiedCategory({ name: "Gear" }, db);
    const lessons = await createClassifiedCategory({ name: "Lessons" }, db);
    const gigs = await createClassifiedCategory({ name: "Gigs" }, db);

    await reorderClassifiedCategories([gigs.id, gear.id, lessons.id], db);

    expect(await names()).toEqual(["Gigs", "Gear", "Lessons"]);
    const rows = await listClassifiedCategoriesWithAdCounts(db);
    expect(rows.map((r) => r.sortOrder)).toEqual([0, 1, 2]);
  });

  it("appends new categories after a reorder", async () => {
    const gear = await createClassifiedCategory({ name: "Gear" }, db);
    const lessons = await createClassifiedCategory({ name: "Lessons" }, db);
    await reorderClassifiedCategories([lessons.id, gear.id], db);
    await createClassifiedCategory({ name: "Gigs" }, db);
    expect(await names()).toEqual(["Lessons", "Gear", "Gigs"]);
  });

  it("rejects a list missing a category, and leaves the order alone", async () => {
    const gear = await createClassifiedCategory({ name: "Gear" }, db);
    await createClassifiedCategory({ name: "Lessons" }, db);
    await expect(
      reorderClassifiedCategories([gear.id], db),
    ).rejects.toBeInstanceOf(ClassifiedCategoryListChangedError);
    expect(await names()).toEqual(["Gear", "Lessons"]);
  });

  it("rejects unknown and duplicate ids", async () => {
    const gear = await createClassifiedCategory({ name: "Gear" }, db);
    await createClassifiedCategory({ name: "Lessons" }, db);
    await expect(
      reorderClassifiedCategories([gear.id, 9999], db),
    ).rejects.toBeInstanceOf(ClassifiedCategoryListChangedError);
    await expect(
      reorderClassifiedCategories([gear.id, gear.id], db),
    ).rejects.toBeInstanceOf(ClassifiedCategoryListChangedError);
  });
});

describe("listClassifiedCategoriesWithAdCounts", () => {
  it("counts each category's ads, including zero", async () => {
    const gear = await createClassifiedCategory({ name: "Gear" }, db);
    await createClassifiedCategory({ name: "Lessons" }, db);
    await insertAd(gear.id);
    await insertAd(gear.id);
    const rows = await listClassifiedCategoriesWithAdCounts(db);
    expect(rows.map((r) => [r.name, r.adCount])).toEqual([
      ["Gear", 2],
      ["Lessons", 0],
    ]);
  });
});

describe("deleteClassifiedCategory", () => {
  it("deletes an empty category", async () => {
    const { id } = await createClassifiedCategory({ name: "Gear" }, db);
    await deleteClassifiedCategory(id, db);
    expect(await db.select().from(classifiedCategories)).toEqual([]);
  });

  it("refuses to delete a category that still has ads", async () => {
    const { id } = await createClassifiedCategory({ name: "Gear" }, db);
    await insertAd(id);
    await expect(deleteClassifiedCategory(id, db)).rejects.toMatchObject({
      name: ClassifiedCategoryInUseError.name,
      adCount: 1,
    });
    expect(await db.select().from(classifiedCategories)).toHaveLength(1);
  });
});
