import { and, eq, inArray } from "drizzle-orm";
import type { DbOrTx, ReadDb } from "~/lib/db";
import { eventTierSettings } from "~/lib/db/schema";

type SettingValues = typeof eventTierSettings.$inferInsert;

const forTier = (eventId: number, tierId: number) =>
  and(
    eq(eventTierSettings.eventId, eventId),
    eq(eventTierSettings.tierId, tierId),
  );

export async function findEventTierSetting(
  db: ReadDb,
  eventId: number,
  tierId: number,
) {
  return db.query.eventTierSettings.findFirst({
    where: forTier(eventId, tierId),
  });
}

export async function listSettingsOfEvent(db: ReadDb, eventId: number) {
  return db
    .select()
    .from(eventTierSettings)
    .where(eq(eventTierSettings.eventId, eventId));
}

export async function listEventTierSettings(
  db: ReadDb,
  eventIds: number[],
  tierIds: number[],
) {
  return db
    .select()
    .from(eventTierSettings)
    .where(
      and(
        inArray(eventTierSettings.eventId, eventIds),
        inArray(eventTierSettings.tierId, tierIds),
      ),
    );
}

/** Inserts the row, or applies just `onExisting` to the one already there. */
export async function upsertEventTierSetting(
  db: DbOrTx,
  values: SettingValues,
  onExisting: Partial<SettingValues>,
) {
  await db
    .insert(eventTierSettings)
    .values(values)
    .onConflictDoUpdate({
      target: [eventTierSettings.eventId, eventTierSettings.tierId],
      set: onExisting,
    });
}

export async function updateEventTierSetting(
  db: DbOrTx,
  eventId: number,
  tierId: number,
  values: Partial<SettingValues>,
) {
  await db
    .update(eventTierSettings)
    .set(values)
    .where(forTier(eventId, tierId));
}

export async function deleteEventTierSetting(
  db: DbOrTx,
  eventId: number,
  tierId: number,
) {
  await db.delete(eventTierSettings).where(forTier(eventId, tierId));
}
