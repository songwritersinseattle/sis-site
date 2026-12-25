import { and, eq, isNotNull } from "drizzle-orm";
import type { ReadDb } from "~/lib/db";
import { workClaims } from "~/lib/db/schema";

/** Whether a unit of work has been claimed and finished, as opposed to being held or never claimed */
export async function isWorkCompleted(
  db: ReadDb,
  scope: string,
  key: string,
): Promise<boolean> {
  const rows = await db
    .select({ id: workClaims.id })
    .from(workClaims)
    .where(
      and(
        eq(workClaims.scope, scope),
        eq(workClaims.key, key),
        isNotNull(workClaims.completedAt),
      ),
    )
    .limit(1);
  return rows.length > 0;
}
