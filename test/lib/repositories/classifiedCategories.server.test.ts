import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { sql } from "drizzle-orm";
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";
import * as repo from "~/lib/repositories/classifiedCategories.server";
import { seedMessaging } from "./messagingFixtures";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

describe("classifiedCategories repository", () => {
  it("counts all ads or only open ones per category", async () => {
    const s = await seedMessaging();
    const mine = async (rows: Promise<{ id: number; adCount: number }[]>) =>
      (await rows).find((c) => c.id === s.categoryId)?.adCount;

    expect(await mine(repo.listCategoriesWithOpenAdCounts(db))).toBe(1);
    await db.execute(sql`update classified_ads set status = 'fulfilled'`);
    expect(await mine(repo.listCategoriesWithOpenAdCounts(db))).toBe(0);
    expect(await mine(repo.listCategoriesWithAdCounts(db))).toBe(1);
  });

  it("finds, updates and deletes one category", async () => {
    const { id } = await repo.insertCategory(db, {
      name: "Zithers",
      sortOrder: 200,
    });

    expect(await repo.findMaxCategorySortOrder(db)).toBe(200);
    expect(await repo.countCategoriesWithId(db, id)).toBe(1);
    await repo.updateCategory(db, id, { name: "Lutes" });
    expect((await repo.findCategoryById(db, id))?.name).toBe("Lutes");
    expect(await repo.listCategoryOptions(db)).toContainEqual({
      id,
      name: "Lutes",
    });
    await repo.deleteCategory(db, id);
    expect(await repo.findCategoryById(db, id)).toBeUndefined();
  });
});
