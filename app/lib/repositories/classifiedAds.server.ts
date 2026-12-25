import { and, desc, eq, gt, inArray, lt, lte, or } from "drizzle-orm";
import type { DbOrTx, ReadDb } from "~/lib/db";
import {
  classifiedAds,
  classifiedCategories,
  user,
  userRestrictions,
} from "~/lib/db/schema";

type AdValues = typeof classifiedAds.$inferInsert;

/** What the listing and the ad page both show. */
const viewColumns = {
  id: classifiedAds.id,
  title: classifiedAds.title,
  description: classifiedAds.description,
  createdAt: classifiedAds.createdAt,
  categoryId: classifiedAds.categoryId,
  categoryName: classifiedCategories.name,
  posterId: classifiedAds.posterId,
  posterName: user.name,
};

const openIn = (categoryId: number | null) =>
  and(
    eq(classifiedAds.status, "open"),
    categoryId === null ? undefined : eq(classifiedAds.categoryId, categoryId),
  );

export async function findAdById(db: ReadDb, id: number) {
  return db.query.classifiedAds.findFirst({
    where: eq(classifiedAds.id, id),
  });
}

export async function findAdWithPoster(db: ReadDb, id: number) {
  return db.query.classifiedAds.findFirst({
    where: eq(classifiedAds.id, id),
    with: { poster: true },
  });
}

/** One ad in any status, with its category and poster names. */
export async function findAdForView(db: ReadDb, id: number) {
  const [ad] = await db
    .select({ ...viewColumns, status: classifiedAds.status })
    .from(classifiedAds)
    .innerJoin(
      classifiedCategories,
      eq(classifiedCategories.id, classifiedAds.categoryId),
    )
    .innerJoin(user, eq(user.id, classifiedAds.posterId))
    .where(eq(classifiedAds.id, id));
  return ad;
}

export async function countOpenAds(db: ReadDb, categoryId: number | null) {
  return db.$count(classifiedAds, openIn(categoryId));
}

export async function listOpenAds(
  db: ReadDb,
  categoryId: number | null,
  { limit, offset }: { limit: number; offset: number },
) {
  return db
    .select(viewColumns)
    .from(classifiedAds)
    .innerJoin(
      classifiedCategories,
      eq(classifiedCategories.id, classifiedAds.categoryId),
    )
    .innerJoin(user, eq(user.id, classifiedAds.posterId))
    .where(openIn(categoryId))
    .orderBy(desc(classifiedAds.createdAt), desc(classifiedAds.id))
    .limit(limit)
    .offset(offset);
}

/** Ads with their poster and any classifieds suspension, for moderation. */
export async function listAdsForModeration(db: ReadDb, ids: number[]) {
  return db
    .select({
      adId: classifiedAds.id,
      title: classifiedAds.title,
      description: classifiedAds.description,
      status: classifiedAds.status,
      categoryName: classifiedCategories.name,
      createdAt: classifiedAds.createdAt,
      posterId: user.id,
      posterName: user.name,
      posterEmail: user.email,
      posterBanned: user.banned,
      postingRestrictionId: userRestrictions.id,
    })
    .from(classifiedAds)
    .innerJoin(
      classifiedCategories,
      eq(classifiedCategories.id, classifiedAds.categoryId),
    )
    .innerJoin(user, eq(user.id, classifiedAds.posterId))
    .leftJoin(
      userRestrictions,
      and(
        eq(userRestrictions.userId, user.id),
        eq(userRestrictions.restriction, "classifieds"),
      ),
    )
    .where(inArray(classifiedAds.id, ids));
}

export async function listAdIdsOfPoster(db: ReadDb, posterId: string) {
  return db
    .select({ id: classifiedAds.id })
    .from(classifiedAds)
    .where(eq(classifiedAds.posterId, posterId));
}

export async function countAdsInCategory(db: ReadDb, categoryId: number) {
  return db.$count(classifiedAds, eq(classifiedAds.categoryId, categoryId));
}

/** Open ads expiring after `now` and no later than `until`. */
export async function listOpenAdsExpiringBetween(
  db: ReadDb,
  now: Date,
  until: Date,
) {
  return db
    .select({ id: classifiedAds.id, expiresAt: classifiedAds.expiresAt })
    .from(classifiedAds)
    .where(
      and(
        eq(classifiedAds.status, "open"),
        gt(classifiedAds.expiresAt, now),
        lte(classifiedAds.expiresAt, until),
      ),
    );
}

export async function insertAd(db: DbOrTx, values: AdValues) {
  const [ad] = await db
    .insert(classifiedAds)
    .values(values)
    .returning({ id: classifiedAds.id });
  return ad;
}

/** Returns the rows updated: none if there is no such ad. */
export async function updateAd(
  db: DbOrTx,
  id: number,
  values: Partial<AdValues>,
) {
  return db
    .update(classifiedAds)
    .set(values)
    .where(eq(classifiedAds.id, id))
    .returning({ id: classifiedAds.id });
}

/** Updates the ad only while it still has status `from`. */
export async function updateAdInStatus(
  db: DbOrTx,
  id: number,
  from: NonNullable<AdValues["status"]>,
  values: Partial<AdValues>,
) {
  return db
    .update(classifiedAds)
    .set(values)
    .where(and(eq(classifiedAds.id, id), eq(classifiedAds.status, from)))
    .returning({ id: classifiedAds.id });
}

/**
 * Reopens the ad if it has expired, or is open and expiring no later than
 * `renewableUntil`.
 */
export async function reopenRenewableAd(
  db: DbOrTx,
  id: number,
  renewableUntil: Date,
  expiresAt: Date,
) {
  return db
    .update(classifiedAds)
    .set({ status: "open", expiresAt })
    .where(
      and(
        eq(classifiedAds.id, id),
        or(
          eq(classifiedAds.status, "expired"),
          and(
            eq(classifiedAds.status, "open"),
            lte(classifiedAds.expiresAt, renewableUntil),
          ),
        ),
      ),
    )
    .returning({ id: classifiedAds.id });
}

export async function expireOpenAds(db: DbOrTx, now: Date) {
  return db
    .update(classifiedAds)
    .set({ status: "expired" })
    .where(
      and(eq(classifiedAds.status, "open"), lt(classifiedAds.expiresAt, now)),
    )
    .returning({ id: classifiedAds.id });
}

export async function deleteAd(db: DbOrTx, id: number) {
  await db.delete(classifiedAds).where(eq(classifiedAds.id, id));
}
