import { and, asc, desc, eq, inArray } from "drizzle-orm";
import type { DbOrTx, ReadDb } from "~/lib/db";
import { registrationTiers } from "~/lib/db/schema";

type TierValues = typeof registrationTiers.$inferInsert;

const inOrder = asc(registrationTiers.sortOrder);

export async function findTierById(db: ReadDb, id: number) {
  return db.query.registrationTiers.findFirst({
    where: eq(registrationTiers.id, id),
  });
}

export async function findTierBySlug(
  db: ReadDb,
  categoryId: number,
  slug: string,
) {
  return db.query.registrationTiers.findFirst({
    where: and(
      eq(registrationTiers.categoryId, categoryId),
      eq(registrationTiers.slug, slug),
    ),
  });
}

export async function listTiersOfCategory(db: ReadDb, categoryId: number) {
  return db.query.registrationTiers.findMany({
    where: eq(registrationTiers.categoryId, categoryId),
    orderBy: inOrder,
  });
}

export async function listPublicTiersOfCategory(
  db: ReadDb,
  categoryId: number,
) {
  return db.query.registrationTiers.findMany({
    where: and(
      eq(registrationTiers.categoryId, categoryId),
      eq(registrationTiers.isPublic, true),
    ),
    orderBy: inOrder,
  });
}

export async function listApprovalTiersOfCategory(
  db: ReadDb,
  categoryId: number,
) {
  return db.query.registrationTiers.findMany({
    where: and(
      eq(registrationTiers.categoryId, categoryId),
      eq(registrationTiers.requiresApproval, true),
    ),
    orderBy: inOrder,
  });
}

/** Tiers of these categories whose registrants are named on event cards. */
export async function listNameShowingTiers(db: ReadDb, categoryIds: number[]) {
  return db.query.registrationTiers.findMany({
    where: and(
      inArray(registrationTiers.categoryId, categoryIds),
      eq(registrationTiers.showNamesOnCards, true),
    ),
    orderBy: inOrder,
  });
}

/** The tier with this slug in each of these categories. */
export async function listTiersBySlug(
  db: ReadDb,
  slug: string,
  categoryIds: number[],
) {
  return db.query.registrationTiers.findMany({
    where: and(
      eq(registrationTiers.slug, slug),
      inArray(registrationTiers.categoryId, categoryIds),
    ),
  });
}

/** The highest sortOrder in the category, or null if it has no tiers. */
export async function findMaxTierSortOrder(db: ReadDb, categoryId: number) {
  const [last] = await db
    .select({ sortOrder: registrationTiers.sortOrder })
    .from(registrationTiers)
    .where(eq(registrationTiers.categoryId, categoryId))
    .orderBy(desc(registrationTiers.sortOrder))
    .limit(1);
  return last?.sortOrder ?? null;
}

export async function insertTier(db: DbOrTx, values: TierValues) {
  await db.insert(registrationTiers).values(values);
}

export async function updateTier(
  db: DbOrTx,
  id: number,
  values: Partial<TierValues>,
) {
  await db
    .update(registrationTiers)
    .set(values)
    .where(eq(registrationTiers.id, id));
}

export async function deleteTier(db: DbOrTx, id: number) {
  await db.delete(registrationTiers).where(eq(registrationTiers.id, id));
}
