import { eq } from "drizzle-orm";
import type { DbOrTx, ReadDb } from "~/lib/db";
import { calendarFeedTokens } from "~/lib/db/schema";

export async function findFeedTokenOfUser(db: ReadDb, userId: string) {
  return db.query.calendarFeedTokens.findFirst({
    where: eq(calendarFeedTokens.userId, userId),
  });
}

export async function findFeedTokenRow(db: ReadDb, token: string) {
  return db.query.calendarFeedTokens.findFirst({
    where: eq(calendarFeedTokens.token, token),
  });
}

export async function insertFeedToken(
  db: DbOrTx,
  userId: string,
  token: string,
) {
  await db.insert(calendarFeedTokens).values({ userId, token });
}

/** Sets the user's token, replacing any they already have. */
export async function replaceFeedToken(
  db: DbOrTx,
  userId: string,
  token: string,
) {
  await db
    .insert(calendarFeedTokens)
    .values({ userId, token })
    .onConflictDoUpdate({
      target: calendarFeedTokens.userId,
      set: { token },
    });
}
