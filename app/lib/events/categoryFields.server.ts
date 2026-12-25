import { withPgAdvisoryLock } from "@ballast-js/database";
import { db, type DbOrTx } from "~/lib/db";
import { categoryFields } from "~/lib/db/schema";
import {
  deleteCategoryFieldById,
  findMaxCategoryFieldSortOrder,
  insertCategoryField,
  listFieldsOfCategory,
} from "~/lib/repositories/categoryFields.server";

/**
 * The one way to load a category's custom fields: always sorted by the
 * admin-configured sortOrder, and a null/undefined category (e.g. a series
 * with no category) yields an empty list.
 */
export async function getCategoryFields(
  categoryId: number | null | undefined,
  dbOrTx: DbOrTx = db,
): Promise<(typeof categoryFields.$inferSelect)[]> {
  if (categoryId == null) return [];
  return listFieldsOfCategory(dbOrTx, categoryId);
}

/** Appends a custom field to a category, after its existing fields. */
export async function addCategoryField(
  categoryId: number,
  field: {
    slug: string;
    label: string;
    description: string | null;
    fieldType: typeof categoryFields.$inferInsert.fieldType;
  },
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await withPgAdvisoryLock(
    dbOrTx,
    `category_fields:${categoryId}`,
    async (tx) => {
      const last = await findMaxCategoryFieldSortOrder(tx, categoryId);

      await insertCategoryField(tx, {
        categoryId,
        ...field,
        sortOrder: last !== null ? last + 1 : 0,
      });
    },
  );
}

export async function deleteCategoryField(
  fieldId: number,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await deleteCategoryFieldById(dbOrTx, fieldId);
}
