import { and, eq, inArray } from "drizzle-orm";
import type { DbOrTx, ReadDb } from "~/lib/db";
import { seriesTierDefaults } from "~/lib/db/schema";

type DefaultValues = typeof seriesTierDefaults.$inferInsert;

const forTier = (seriesId: number, tierId: number) =>
  and(
    eq(seriesTierDefaults.seriesId, seriesId),
    eq(seriesTierDefaults.tierId, tierId),
  );

export async function findSeriesTierDefault(
  db: ReadDb,
  seriesId: number,
  tierId: number,
) {
  return db.query.seriesTierDefaults.findFirst({
    where: forTier(seriesId, tierId),
  });
}

export async function listDefaultsOfSeries(db: ReadDb, seriesId: number) {
  return db
    .select()
    .from(seriesTierDefaults)
    .where(eq(seriesTierDefaults.seriesId, seriesId));
}

export async function listSeriesTierDefaults(
  db: ReadDb,
  seriesIds: number[],
  tierIds: number[],
) {
  return db
    .select()
    .from(seriesTierDefaults)
    .where(
      and(
        inArray(seriesTierDefaults.seriesId, seriesIds),
        inArray(seriesTierDefaults.tierId, tierIds),
      ),
    );
}

/** Sets these columns on the series' row for the tier, creating it if needed. */
export async function upsertSeriesTierDefault(
  db: DbOrTx,
  seriesId: number,
  tierId: number,
  values: Partial<Omit<DefaultValues, "seriesId" | "tierId">>,
) {
  await db
    .insert(seriesTierDefaults)
    .values({ seriesId, tierId, ...values })
    .onConflictDoUpdate({
      target: [seriesTierDefaults.seriesId, seriesTierDefaults.tierId],
      set: values,
    });
}
