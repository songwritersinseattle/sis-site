import { db, type DbOrTx } from "~/lib/db";
import type { eventCategories } from "~/lib/db/schema";
import * as categoriesRepository from "~/lib/repositories/eventCategories.server";

export async function createCategory(
  input: { name: string; slug: string },
  dbOrTx: DbOrTx = db,
): Promise<{ id: number }> {
  return categoriesRepository.insertCategory(dbOrTx, input);
}

export async function updateCategory(
  categoryId: number,
  values: Partial<typeof eventCategories.$inferInsert>,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await categoriesRepository.updateCategory(dbOrTx, categoryId, values);
}

export async function deleteCategory(
  categoryId: number,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await categoriesRepository.deleteCategory(dbOrTx, categoryId);
}
