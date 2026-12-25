import { randomBytes } from "node:crypto";
import { db, type DbOrTx } from "~/lib/db";
import {
  findFeedTokenOfUser,
  findFeedTokenRow,
  insertFeedToken,
  replaceFeedToken,
} from "~/lib/repositories/calendarFeedTokens.server";

function generateToken(): string {
  return randomBytes(24).toString("base64url");
}

export async function getCalendarFeedToken(
  userId: string,
  dbOrTx: DbOrTx = db,
): Promise<string | null> {
  const row = await findFeedTokenOfUser(dbOrTx, userId);
  return row?.token ?? null;
}

/**
 * Get-or-create: returns the member's existing feed token, or mints and
 * stores a new one on first request. Doesn't pre-check under a transaction —
 * a race between two concurrent calls (e.g. two tabs loading before either
 * has a token) means the loser's insert hits the unique index and throws,
 * surfacing as a user-visible error rather than silently swallowing it, in
 * line with this repo's general preference for failing loudly on conflicts.
 */
export async function getOrCreateCalendarFeedToken(
  userId: string,
  dbOrTx: DbOrTx = db,
): Promise<string> {
  const existing = await getCalendarFeedToken(userId, dbOrTx);
  if (existing) return existing;

  const token = generateToken();
  await insertFeedToken(dbOrTx, userId, token);
  return token;
}

/**
 * Replaces a member's feed token with a freshly generated one, invalidating
 * any previously issued feed URL (e.g. after a link leaked).
 */
export async function regenerateCalendarFeedToken(
  userId: string,
  dbOrTx: DbOrTx = db,
): Promise<string> {
  const token = generateToken();
  await replaceFeedToken(dbOrTx, userId, token);
  return token;
}

export async function getUserIdForCalendarFeedToken(
  token: string,
  dbOrTx: DbOrTx = db,
): Promise<string | null> {
  const row = await findFeedTokenRow(dbOrTx, token);
  return row?.userId ?? null;
}
