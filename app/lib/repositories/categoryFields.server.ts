import { asc, desc, eq } from "drizzle-orm";
import type { DbOrTx, ReadDb } from "~/lib/db";
import { categoryFields } from "~/lib/db/schema";

export async function listFieldsOfCategory(db: ReadDb, categoryId: number) {
  return db
    .select()
    .from(categoryFields)
    .where(eq(categoryFields.categoryId, categoryId))
    .orderBy(asc(categoryFields.sortOrder));
}

export async function findMaxCategoryFieldSortOrder(
  db: ReadDb,
  categoryId: number,
) {
  const [last] = await db
    .select({ sortOrder: categoryFields.sortOrder })
    .from(categoryFields)
    .where(eq(categoryFields.categoryId, categoryId))
    .orderBy(desc(categoryFields.sortOrder))
    .limit(1);
  return last?.sortOrder ?? null;
}

export async function insertCategoryField(
  db: DbOrTx,
  values: typeof categoryFields.$inferInsert,
) {
  await db.insert(categoryFields).values(values);
}

export async function deleteCategoryFieldById(db: DbOrTx, id: number) {
  await db.delete(categoryFields).where(eq(categoryFields.id, id));
}
