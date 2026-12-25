import { db, type DbOrTx } from "~/lib/db";
import { type UserRestriction } from "~/lib/db/schema";
import {
  deleteRestriction,
  findRestriction,
  insertRestriction,
} from "~/lib/repositories/userRestrictions.server";

export async function isUserRestricted(
  userId: string,
  restriction: UserRestriction,
  dbOrTx: DbOrTx = db,
): Promise<boolean> {
  const row = await findRestriction(dbOrTx, userId, restriction);
  return row !== undefined;
}

/**
 * Puts a restriction on a member (#201). Deliberately not idempotent: the
 * unique(userId, restriction) constraint throws on a repeat, surfacing a
 * double-submit instead of silently overwriting the original reason.
 */
export async function restrictUser(
  userId: string,
  restriction: UserRestriction,
  reason: string | null,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await insertRestriction(dbOrTx, {
    userId,
    restriction,
    reason: reason?.trim() || null,
  });
}

export async function liftUserRestriction(
  userId: string,
  restriction: UserRestriction,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await deleteRestriction(dbOrTx, userId, restriction);
}
