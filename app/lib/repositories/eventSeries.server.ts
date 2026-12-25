import { and, asc, eq, inArray, ne, type SQL } from "drizzle-orm";
import type { DbOrTx, ReadDb } from "~/lib/db";
import { eventSeries, registrationTiers } from "~/lib/db/schema";

type SeriesValues = typeof eventSeries.$inferInsert;

const activePublic = and(
  eq(eventSeries.isPublic, true),
  eq(eventSeries.isActive, true),
);

export async function findSeriesById(db: ReadDb, id: number) {
  return db.query.eventSeries.findFirst({ where: eq(eventSeries.id, id) });
}

export async function findPublicSeriesBySlug(db: ReadDb, slug: string) {
  return db.query.eventSeries.findFirst({
    where: and(eq(eventSeries.slug, slug), eq(eventSeries.isPublic, true)),
  });
}

/** A series with this slug that isn't the one given, to spot a clash. */
export async function findOtherSeriesBySlug(
  db: ReadDb,
  slug: string,
  id: number,
) {
  return db.query.eventSeries.findFirst({
    where: and(eq(eventSeries.slug, slug), ne(eventSeries.id, id)),
  });
}

/** Series matching a condition the caller builds, or all of them. */
export async function listSeriesWhere(db: ReadDb, where: SQL | undefined) {
  return db.select().from(eventSeries).where(where);
}

/** Every series by name, each with its category's name. */
export async function listSeriesWithCategoryName(db: ReadDb) {
  return db.query.eventSeries.findMany({
    with: { category: { columns: { name: true } } },
    orderBy: asc(eventSeries.name),
  });
}

/** Like `listSeriesWithCategoryName`, but only active, public series. */
export async function listActivePublicSeriesWithCategoryName(db: ReadDb) {
  return db.query.eventSeries.findMany({
    with: { category: { columns: { name: true } } },
    where: activePublic,
    orderBy: asc(eventSeries.name),
  });
}

/** Each series' id and name, for a picker. */
export async function listSeriesOptions(db: ReadDb) {
  return db
    .select({ id: eventSeries.id, name: eventSeries.name })
    .from(eventSeries)
    .orderBy(asc(eventSeries.name));
}

/** For each of these series, its category's tier with this slug, if any. */
export async function listSeriesTiersBySlug(
  db: ReadDb,
  seriesIds: number[],
  tierSlug: string,
) {
  return db
    .select({ seriesId: eventSeries.id, tier: registrationTiers })
    .from(eventSeries)
    .innerJoin(
      registrationTiers,
      and(
        eq(registrationTiers.categoryId, eventSeries.categoryId),
        eq(registrationTiers.slug, tierSlug),
      ),
    )
    .where(inArray(eventSeries.id, seriesIds));
}

export async function insertSeries(db: DbOrTx, values: SeriesValues) {
  const [series] = await db
    .insert(eventSeries)
    .values(values)
    .returning({ id: eventSeries.id });
  return series;
}

export async function updateSeries(
  db: DbOrTx,
  id: number,
  values: Partial<SeriesValues>,
) {
  await db.update(eventSeries).set(values).where(eq(eventSeries.id, id));
}

export async function deleteSeries(db: DbOrTx, id: number) {
  await db.delete(eventSeries).where(eq(eventSeries.id, id));
}
