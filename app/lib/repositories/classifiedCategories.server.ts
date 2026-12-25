import { and, asc, count, eq, getTableColumns, max } from "drizzle-orm";
import type { DbOrTx, ReadDb } from "~/lib/db";
import { classifiedAds, classifiedCategories } from "~/lib/db/schema";

type CategoryValues = typeof classifiedCategories.$inferInsert;

const inOrder = [
  asc(classifiedCategories.sortOrder),
  asc(classifiedCategories.id),
];

export async function findCategoryById(db: ReadDb, id: number) {
  return db.query.classifiedCategories.findFirst({
    where: eq(classifiedCategories.id, id),
  });
}

export async function listCategoryOptions(db: ReadDb) {
  return db
    .select({ id: classifiedCategories.id, name: classifiedCategories.name })
    .from(classifiedCategories)
    .orderBy(...inOrder);
}

/** Every category with its ads counted in every status. */
export async function listCategoriesWithAdCounts(db: ReadDb) {
  return db
    .select({
      ...getTableColumns(classifiedCategories),
      adCount: count(classifiedAds.id),
    })
    .from(classifiedCategories)
    .leftJoin(
      classifiedAds,
      eq(classifiedAds.categoryId, classifiedCategories.id),
    )
    .groupBy(classifiedCategories.id)
    .orderBy(...inOrder);
}

export async function listCategoriesWithOpenAdCounts(db: ReadDb) {
  return db
    .select({
      id: classifiedCategories.id,
      name: classifiedCategories.name,
      adCount: count(classifiedAds.id),
    })
    .from(classifiedCategories)
    .leftJoin(
      classifiedAds,
      and(
        eq(classifiedAds.categoryId, classifiedCategories.id),
        eq(classifiedAds.status, "open"),
      ),
    )
    .groupBy(classifiedCategories.id)
    .orderBy(...inOrder);
}

export async function countCategoriesWithId(db: ReadDb, id: number) {
  return db.$count(classifiedCategories, eq(classifiedCategories.id, id));
}

/** The highest sortOrder of any category, or null if there are none. */
export async function findMaxCategorySortOrder(db: ReadDb) {
  const [row] = await db
    .select({ highest: max(classifiedCategories.sortOrder) })
    .from(classifiedCategories);
  return row.highest;
}

export async function insertCategory(db: DbOrTx, values: CategoryValues) {
  const [category] = await db
    .insert(classifiedCategories)
    .values(values)
    .returning({ id: classifiedCategories.id });
  return category;
}

export async function updateCategory(
  db: DbOrTx,
  id: number,
  values: Partial<CategoryValues>,
) {
  await db
    .update(classifiedCategories)
    .set(values)
    .where(eq(classifiedCategories.id, id));
}

export async function deleteCategory(db: DbOrTx, id: number) {
  await db.delete(classifiedCategories).where(eq(classifiedCategories.id, id));
}
