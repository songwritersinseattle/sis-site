import { and, eq, isNull, or } from "drizzle-orm";
import type { DbOrTx, ReadDb } from "~/lib/db";
import { notificationOverrides, user } from "~/lib/db/schema";

type OverrideValues = typeof notificationOverrides.$inferInsert;
type NotificationKind = OverrideValues["notificationType"];

const ofUserAndType = (userId: string, type: NotificationKind) =>
  and(
    eq(notificationOverrides.userId, userId),
    eq(notificationOverrides.notificationType, type),
  );

export async function findOverride(
  db: ReadDb,
  userId: string,
  type: NotificationKind,
) {
  return db.query.notificationOverrides.findFirst({
    where: ofUserAndType(userId, type),
  });
}

export async function listOverridesOfUser(db: ReadDb, userId: string) {
  return db.query.notificationOverrides.findMany({
    where: eq(notificationOverrides.userId, userId),
  });
}

/** Members who switched this type on and aren't banned. */
export async function listUserIdsOptedIn(db: ReadDb, type: NotificationKind) {
  return db
    .select({ id: user.id })
    .from(notificationOverrides)
    .innerJoin(user, eq(notificationOverrides.userId, user.id))
    .where(
      and(
        eq(notificationOverrides.notificationType, type),
        eq(notificationOverrides.enabled, true),
        or(isNull(user.banned), eq(user.banned, false)),
      ),
    );
}

export async function insertOverrides(db: DbOrTx, rows: OverrideValues[]) {
  await db.insert(notificationOverrides).values(rows);
}

export async function deleteOverride(
  db: DbOrTx,
  userId: string,
  type: NotificationKind,
) {
  await db.delete(notificationOverrides).where(ofUserAndType(userId, type));
}

export async function deleteOverridesOfUser(db: DbOrTx, userId: string) {
  await db
    .delete(notificationOverrides)
    .where(eq(notificationOverrides.userId, userId));
}
