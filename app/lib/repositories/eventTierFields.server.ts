import { and, asc, desc, eq, inArray } from "drizzle-orm";
import type { DbOrTx, ReadDb } from "~/lib/db";
import { eventTierFields } from "~/lib/db/schema";

export async function listEventTierFields(
  db: ReadDb,
  eventId: number,
  tierIds: number[],
) {
  return db.query.eventTierFields.findMany({
    where: and(
      eq(eventTierFields.eventId, eventId),
      inArray(eventTierFields.tierId, tierIds),
    ),
    orderBy: asc(eventTierFields.sortOrder),
  });
}

export async function findMaxEventTierFieldSortOrder(
  db: ReadDb,
  eventId: number,
  tierId: number,
) {
  const [last] = await db
    .select({ sortOrder: eventTierFields.sortOrder })
    .from(eventTierFields)
    .where(
      and(
        eq(eventTierFields.eventId, eventId),
        eq(eventTierFields.tierId, tierId),
      ),
    )
    .orderBy(desc(eventTierFields.sortOrder))
    .limit(1);
  return last?.sortOrder ?? null;
}

export async function insertEventTierFields(
  db: DbOrTx,
  rows: (typeof eventTierFields.$inferInsert)[],
) {
  await db.insert(eventTierFields).values(rows);
}

export async function deleteEventTierField(db: DbOrTx, id: number) {
  await db.delete(eventTierFields).where(eq(eventTierFields.id, id));
}

export async function listFieldsAcrossEvents(
  db: ReadDb,
  eventIds: number[],
  tierIds: number[],
) {
  return db.query.eventTierFields.findMany({
    where: and(
      inArray(eventTierFields.eventId, eventIds),
      inArray(eventTierFields.tierId, tierIds),
    ),
    orderBy: asc(eventTierFields.sortOrder),
  });
}

/** One row per field of the event, giving only which tier it belongs to. */
export async function listTierIdsWithEventFields(db: ReadDb, eventId: number) {
  return db.query.eventTierFields.findMany({
    where: eq(eventTierFields.eventId, eventId),
    columns: { tierId: true },
  });
}
