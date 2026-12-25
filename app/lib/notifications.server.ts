import { db, type DbOrTx } from "~/lib/db";
import {
  ALL_NOTIFICATION_TYPES,
  NOTIFICATION_TYPES,
  type NotificationType,
} from "~/lib/notifications";
import {
  deleteOverride,
  deleteOverridesOfUser,
  findOverride,
  insertOverrides,
  listOverridesOfUser,
} from "~/lib/repositories/notificationOverrides.server";
import { listHoldersOfRole } from "~/lib/repositories/userRoles.server";

/**
 * Whether a user wants to receive a given notification type. Falls back to
 * the type's defaultEnabled when the user has never overridden it — a row
 * in notification_opt_outs is only ever created to record an explicit
 * choice that diverges from that default, in either direction.
 */
export async function isNotificationEnabled(
  userId: string,
  type: NotificationType,
  dbOrTx: DbOrTx = db,
): Promise<boolean> {
  const override = await findOverride(dbOrTx, userId, type);
  return override ? override.enabled : NOTIFICATION_TYPES[type].defaultEnabled;
}

export async function getEnabledNotificationTypes(
  userId: string,
  dbOrTx: DbOrTx = db,
): Promise<NotificationType[]> {
  const overrides = await listOverridesOfUser(dbOrTx, userId);
  const overrideByType = new Map(
    overrides.map((row) => [row.notificationType, row.enabled]),
  );
  return ALL_NOTIFICATION_TYPES.filter(
    (type) =>
      overrideByType.get(type) ?? NOTIFICATION_TYPES[type].defaultEnabled,
  );
}

/**
 * Sets a single notification type's enabled state for a user, leaving every
 * other type's preference untouched. Unlike setEnabledNotificationTypes
 * (a wholesale replace of every type at once), this only touches the one
 * override row for `type` — e.g. the account-setup flow (#237) only ever
 * has an opinion about `newEvent`, and must not reset preferences a user
 * already customized on their profile page.
 */
export async function setNotificationEnabled(
  userId: string,
  type: NotificationType,
  enabled: boolean,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await deleteOverride(dbOrTx, userId, type);
  if (enabled !== NOTIFICATION_TYPES[type].defaultEnabled) {
    await insertOverrides(dbOrTx, [
      { userId, notificationType: type, enabled },
    ]);
  }
}

/**
 * Replaces a user's full set of notification preference overrides to match
 * the given list of enabled types. Only stores a row for a type when the
 * desired state diverges from that type's defaultEnabled — a type left at
 * its default has no row at all, so introducing a new type (on or off by
 * default) never requires backfilling existing users. Mirrors the
 * delete-then-reinsert pattern used for role assignment
 * (~/routes/admin/user-detail.tsx) rather than an upsert, since this is a
 * wholesale replace of the user's preferences, not a targeted update.
 */
export async function setEnabledNotificationTypes(
  userId: string,
  enabledTypes: NotificationType[],
  dbOrTx: DbOrTx = db,
): Promise<void> {
  const enabled = new Set(enabledTypes);
  const overrides = ALL_NOTIFICATION_TYPES.filter(
    (type) => enabled.has(type) !== NOTIFICATION_TYPES[type].defaultEnabled,
  ).map((type) => ({
    userId,
    notificationType: type,
    enabled: enabled.has(type),
  }));

  await deleteOverridesOfUser(dbOrTx, userId);
  if (overrides.length > 0) {
    await insertOverrides(dbOrTx, overrides);
  }
}

/** Every superadmin, shaped as a notification recipient. */
export async function getSuperadminRecipients(
  dbOrTx: DbOrTx = db,
): Promise<{ userId: string; name: string; email: string }[]> {
  const roles = await listHoldersOfRole(dbOrTx, "superadmin");
  return roles.map(({ user: { id, name, email } }) => ({
    userId: id,
    name,
    email,
  }));
}
