import { and, asc, desc, eq, inArray } from "drizzle-orm";
import type { DbOrTx, ReadDb } from "~/lib/db";
import { seriesTierFields } from "~/lib/db/schema";

export async function listSeriesTierFields(
  db: ReadDb,
  seriesId: number,
  tierIds: number[],
) {
  return db.query.seriesTierFields.findMany({
    where: and(
      eq(seriesTierFields.seriesId, seriesId),
      inArray(seriesTierFields.tierId, tierIds),
    ),
    orderBy: asc(seriesTierFields.sortOrder),
  });
}

export async function findMaxSeriesTierFieldSortOrder(
  db: ReadDb,
  seriesId: number,
  tierId: number,
) {
  const [last] = await db
    .select({ sortOrder: seriesTierFields.sortOrder })
    .from(seriesTierFields)
    .where(
      and(
        eq(seriesTierFields.seriesId, seriesId),
        eq(seriesTierFields.tierId, tierId),
      ),
    )
    .orderBy(desc(seriesTierFields.sortOrder))
    .limit(1);
  return last?.sortOrder ?? null;
}

export async function insertSeriesTierFields(
  db: DbOrTx,
  rows: (typeof seriesTierFields.$inferInsert)[],
) {
  await db.insert(seriesTierFields).values(rows);
}

export async function deleteSeriesTierField(db: DbOrTx, id: number) {
  await db.delete(seriesTierFields).where(eq(seriesTierFields.id, id));
}

/** Every field the series has, across all tiers. */
export async function listAllFieldsOfSeries(db: ReadDb, seriesId: number) {
  return db.query.seriesTierFields.findMany({
    where: eq(seriesTierFields.seriesId, seriesId),
  });
}
