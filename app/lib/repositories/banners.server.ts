import {
  and,
  asc,
  count,
  desc,
  eq,
  getTableColumns,
  gt,
  inArray,
  isNotNull,
  isNull,
  lte,
  max,
  notExists,
  or,
  sql,
} from "drizzle-orm";
import type { DbOrTx, ReadDb } from "~/lib/db";
import { bannerDismissals, banners } from "~/lib/db/schema";

type BannerValues = typeof banners.$inferInsert;

const inOrder = [asc(banners.sortOrder), asc(banners.id)];

/** Active, and inside the optional [startsAt, endsAt) window at `now`. */
function isLive(now: Date) {
  return and(
    eq(banners.active, true),
    or(isNull(banners.startsAt), lte(banners.startsAt, now)),
    or(isNull(banners.endsAt), gt(banners.endsAt, now)),
  );
}

export async function findBannerById(db: ReadDb, id: number) {
  return db.query.banners.findFirst({ where: eq(banners.id, id) });
}

export async function findLiveDismissibleBanner(
  db: ReadDb,
  id: number,
  now: Date,
) {
  return db.query.banners.findFirst({
    where: and(eq(banners.id, id), eq(banners.dismissible, true), isLive(now)),
    columns: { id: true },
  });
}

/**
 * Live banners for this viewer: logged-out visitors (`userId` null) get only
 * `everyone` banners, and a member doesn't get those they've dismissed.
 */
export async function listLiveBannersForViewer(
  db: ReadDb,
  userId: string | null,
  now: Date,
) {
  return db
    .select()
    .from(banners)
    .where(
      and(
        isLive(now),
        userId !== null
          ? notExists(
              db
                .select({ one: bannerDismissals.bannerId })
                .from(bannerDismissals)
                .where(
                  and(
                    eq(bannerDismissals.bannerId, banners.id),
                    eq(bannerDismissals.userId, userId),
                  ),
                ),
            )
          : undefined,
        inArray(
          banners.audience,
          userId !== null ? ["members", "everyone"] : ["everyone"],
        ),
      ),
    )
    .orderBy(...inOrder);
}

export async function listBannersWithDismissalCounts(db: ReadDb) {
  return db
    .select({
      ...getTableColumns(banners),
      dismissalCount: count(bannerDismissals.userId),
    })
    .from(banners)
    .leftJoin(bannerDismissals, eq(bannerDismissals.bannerId, banners.id))
    .groupBy(banners.id)
    .orderBy(...inOrder);
}

/**
 * Banners that have started and are active, plus any this user dismissed,
 * newest first, each with when the user dismissed it.
 */
export async function listBannerHistory(db: ReadDb, userId: string, now: Date) {
  const postedAt = sql<Date>`coalesce(${banners.startsAt}, ${banners.createdAt})`;
  return db
    .select({
      banner: getTableColumns(banners),
      dismissedAt: bannerDismissals.dismissedAt,
    })
    .from(banners)
    .leftJoin(
      bannerDismissals,
      and(
        eq(bannerDismissals.bannerId, banners.id),
        eq(bannerDismissals.userId, userId),
      ),
    )
    .where(
      or(
        and(
          eq(banners.active, true),
          or(isNull(banners.startsAt), lte(banners.startsAt, now)),
        ),
        isNotNull(bannerDismissals.dismissedAt),
      ),
    )
    .orderBy(desc(postedAt), desc(banners.id));
}

/** The highest sortOrder of any banner, or null if there are none. */
export async function findMaxBannerSortOrder(db: ReadDb) {
  const [row] = await db
    .select({ highest: max(banners.sortOrder) })
    .from(banners);
  return row.highest;
}

export async function insertBanner(db: DbOrTx, values: BannerValues) {
  const [banner] = await db
    .insert(banners)
    .values(values)
    .returning({ id: banners.id });
  return banner;
}

export async function updateBanner(
  db: DbOrTx,
  id: number,
  values: Partial<BannerValues>,
) {
  await db.update(banners).set(values).where(eq(banners.id, id));
}

export async function deleteBanner(db: DbOrTx, id: number) {
  await db.delete(banners).where(eq(banners.id, id));
}
