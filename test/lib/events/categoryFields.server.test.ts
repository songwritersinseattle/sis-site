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
import { categoryFields, eventCategories } from "~/lib/db/schema";
import { addCategoryField } from "~/lib/events/categoryFields.server";

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

describe("addCategoryField", () => {
  it("appends each new field after the existing ones", async () => {
    const [category] = await db
      .insert(eventCategories)
      .values({ name: "Open Mic", slug: "open-mic" })
      .returning({ id: eventCategories.id });
    const field = (slug: string) => ({
      slug,
      label: slug,
      description: null,
      fieldType: "text" as const,
    });

    await addCategoryField(category.id, field("a"));
    await addCategoryField(category.id, field("b"));
    await addCategoryField(category.id, field("c"));

    const rows = await db
      .select()
      .from(categoryFields)
      .where(eq(categoryFields.categoryId, category.id))
      .orderBy(categoryFields.sortOrder);
    expect(rows.map((r) => [r.slug, r.sortOrder])).toEqual([
      ["a", 0],
      ["b", 1],
      ["c", 2],
    ]);
  });
});
