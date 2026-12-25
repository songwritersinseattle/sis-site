import { and, eq, isNull } from "drizzle-orm";
import type { DbOrTx } from "~/lib/db";
import { impersonations } from "~/lib/db/schema";

export async function insertImpersonation(
  db: DbOrTx,
  values: typeof impersonations.$inferInsert,
) {
  await db.insert(impersonations).values(values);
}

/** Ends the session's impersonation, if one is still open. */
export async function endOpenImpersonation(
  db: DbOrTx,
  sessionId: string,
  endedAt: Date,
) {
  await db
    .update(impersonations)
    .set({ endedAt })
    .where(
      and(
        eq(impersonations.sessionId, sessionId),
        isNull(impersonations.endedAt),
      ),
    );
}
