import { asc, eq } from "drizzle-orm";
import type { DbOrTx, ReadDb } from "~/lib/db";
import { eventCategories } from "~/lib/db/schema";

export async function listCategories(db: ReadDb) {
  return db.select().from(eventCategories).orderBy(asc(eventCategories.name));
}

export async function findCategoryById(db: ReadDb, id: number) {
  return db.query.eventCategories.findFirst({
    where: eq(eventCategories.id, id),
  });
}

export async function findCategoryBySlug(db: ReadDb, slug: string) {
  return db.query.eventCategories.findFirst({
    where: eq(eventCategories.slug, slug),
  });
}

export async function insertCategory(
  db: DbOrTx,
  values: typeof eventCategories.$inferInsert,
) {
  const [category] = await db
    .insert(eventCategories)
    .values(values)
    .returning({ id: eventCategories.id });
  return category;
}

export async function updateCategory(
  db: DbOrTx,
  id: number,
  values: Partial<typeof eventCategories.$inferInsert>,
) {
  await db
    .update(eventCategories)
    .set(values)
    .where(eq(eventCategories.id, id));
}

export async function deleteCategory(db: DbOrTx, id: number) {
  await db.delete(eventCategories).where(eq(eventCategories.id, id));
}

/** Each category's id and name, for a picker. */
export async function listCategoryOptions(db: ReadDb) {
  return db
    .select({ id: eventCategories.id, name: eventCategories.name })
    .from(eventCategories)
    .orderBy(asc(eventCategories.name));
}
