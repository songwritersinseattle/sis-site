import { withPgAdvisoryLock } from "@ballast-js/database";
import { db, type DbOrTx } from "~/lib/db";
import type { ReadDb } from "~/lib/db-context";
import { countAdsInCategory } from "~/lib/repositories/classifiedAds.server";
import {
  deleteCategory,
  findMaxCategorySortOrder,
  insertCategory,
  listCategoriesWithAdCounts,
  listCategoryOptions,
  updateCategory,
} from "~/lib/repositories/classifiedCategories.server";

export class ClassifiedCategoryInUseError extends Error {
  constructor(
    categoryId: number,
    readonly adCount: number,
  ) {
    super(
      `Classified category ${categoryId} still has ${adCount} ad${adCount === 1 ? "" : "s"}`,
    );
    this.name = "ClassifiedCategoryInUseError";
  }
}

export class ClassifiedCategoryNameTakenError extends Error {
  constructor(name: string) {
    super(`There is already a classified category named "${name}"`);
    this.name = "ClassifiedCategoryNameTakenError";
  }
}

export class ClassifiedCategoryListChangedError extends Error {
  constructor() {
    super("The classified categories changed while reordering");
    this.name = "ClassifiedCategoryListChangedError";
  }
}

/** Rethrows a Postgres unique violation on `name` as a typed error. */
function rethrowIfNameTaken(e: unknown, name: string): never {
  const code = (e as { cause?: { code?: string } })?.cause?.code;
  if (code === "23505") throw new ClassifiedCategoryNameTakenError(name);
  throw e;
}

/** Every category with how many ads use it, in display order. */
export async function listClassifiedCategoriesWithAdCounts(dbOrTx: ReadDb) {
  return listCategoriesWithAdCounts(dbOrTx);
}

/**
 * Creates a category after every existing one; admins reorder by dragging
 * (see reorderClassifiedCategories). A duplicate name throws
 * ClassifiedCategoryNameTakenError.
 */
export async function createClassifiedCategory(
  values: { name: string },
  dbOrTx: DbOrTx = db,
): Promise<{ id: number }> {
  return withPgAdvisoryLock(dbOrTx, "classified_categories", async (tx) => {
    const highest = await findMaxCategorySortOrder(tx);
    const category = await insertCategory(tx, {
      name: values.name,
      sortOrder: (highest ?? -1) + 1,
    });
    return category;
  }).catch((e) => rethrowIfNameTaken(e, values.name));
}

/** Renames a category. A duplicate name throws ClassifiedCategoryNameTakenError. */
export async function updateClassifiedCategory(
  categoryId: number,
  values: { name: string },
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await updateCategory(dbOrTx, categoryId, values).catch((e) =>
    rethrowIfNameTaken(e, values.name),
  );
}

/**
 * Sets the display order to `orderedIds`, renumbering `sortOrder` 0..n-1.
 * `orderedIds` must name every existing category exactly once; if a category
 * was added or deleted since the admin loaded the list, this throws
 * ClassifiedCategoryListChangedError rather than guessing where it belongs.
 */
export async function reorderClassifiedCategories(
  orderedIds: number[],
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await withPgAdvisoryLock(dbOrTx, "classified_categories", async (tx) => {
    const existing = await listCategoryOptions(tx);
    const sameSet =
      orderedIds.length === existing.length &&
      new Set(orderedIds).size === orderedIds.length &&
      existing.every((row) => orderedIds.includes(row.id));
    if (!sameSet) throw new ClassifiedCategoryListChangedError();

    for (const [index, id] of orderedIds.entries()) {
      await updateCategory(tx, id, { sortOrder: index });
    }
  });
}

/**
 * Deletes a category that has no ads. Throws ClassifiedCategoryInUseError
 * otherwise so the admin sees why; the ads' ON DELETE RESTRICT foreign key
 * stays as the backstop for a race with a concurrent post.
 */
export async function deleteClassifiedCategory(
  categoryId: number,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  const adCount = await countAdsInCategory(dbOrTx, categoryId);
  if (adCount > 0) throw new ClassifiedCategoryInUseError(categoryId, adCount);
  await deleteCategory(dbOrTx, categoryId);
}
