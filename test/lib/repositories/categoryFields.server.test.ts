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
import * as repo from "~/lib/repositories/categoryFields.server";
import { seedEventSetup } from "./eventSetupFixtures";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

describe("categoryFields repository", () => {
  it("orders a category's fields and deletes one", async () => {
    const s = await seedEventSetup();
    expect(
      await repo.findMaxCategoryFieldSortOrder(db, s.categoryId),
    ).toBeNull();
    for (const [slug, sortOrder] of [
      ["b", 1],
      ["a", 0],
    ] as const) {
      await repo.insertCategoryField(db, {
        categoryId: s.categoryId,
        slug,
        label: slug,
        fieldType: "text",
        sortOrder,
      });
    }

    const rows = await repo.listFieldsOfCategory(db, s.categoryId);
    expect(rows.map((r) => r.slug)).toEqual(["a", "b"]);
    expect(await repo.findMaxCategoryFieldSortOrder(db, s.categoryId)).toBe(1);

    await repo.deleteCategoryFieldById(db, rows[0].id);
    expect(await repo.listFieldsOfCategory(db, s.categoryId)).toHaveLength(1);
  });
});
