import { and, eq, gt, inArray } from "drizzle-orm";
import type { DbOrTx, ReadDb } from "~/lib/db";
import { session } from "~/lib/db/schema";

/** A session of the user's used after `since`. */
export async function findSessionActiveSince(
  db: ReadDb,
  userId: string,
  since: Date,
) {
  return db.query.session.findFirst({
    where: and(eq(session.userId, userId), gt(session.updatedAt, since)),
  });
}

export async function deleteSessionsOfUsers(db: DbOrTx, userIds: string[]) {
  await db.delete(session).where(inArray(session.userId, userIds));
}
