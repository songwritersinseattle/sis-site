import { and, asc, eq, or, type SQL } from "drizzle-orm";
import type { DbOrTx, ReadDb } from "~/lib/db";
import {
  capabilityGrants,
  type Capability,
  type CapabilityGrantScopeType,
} from "~/lib/db/schema";

/** The category, series and event a grant may be scoped to in order to cover something. */
export type CapabilityGrantScope = {
  categoryId?: number | null;
  seriesId?: number | null;
  eventId?: number | null;
};

/**
 * The scope conditions that cover `scope`: global always does; category,
 * series and event only when that level's id is given (a series check has no
 * eventId, so a grant on some event never matches).
 */
function coversScope(scope: CapabilityGrantScope): SQL | undefined {
  const levels = [
    ["category", scope.categoryId],
    ["series", scope.seriesId],
    ["event", scope.eventId],
  ] as const;
  return or(
    eq(capabilityGrants.scopeType, "global"),
    ...levels.map(([scopeType, scopeId]) =>
      scopeId == null
        ? undefined
        : and(
            eq(capabilityGrants.scopeType, scopeType),
            eq(capabilityGrants.scopeId, scopeId),
          ),
    ),
  );
}

export async function listGlobalGrantsOfUser(db: ReadDb, userId: string) {
  return db.query.capabilityGrants.findMany({
    where: and(
      eq(capabilityGrants.userId, userId),
      eq(capabilityGrants.scopeType, "global"),
    ),
  });
}

/** A grant giving the user `capability` over `scope`, at any level that covers it. */
export async function findGrantCovering(
  db: ReadDb,
  userId: string,
  capability: Capability,
  scope: CapabilityGrantScope,
) {
  return db.query.capabilityGrants.findFirst({
    where: and(
      eq(capabilityGrants.userId, userId),
      eq(capabilityGrants.capability, capability),
      coversScope(scope),
    ),
  });
}

/** Every grant of `capability` that covers `scope`, each with its user. */
export async function listGrantsCovering(
  db: ReadDb,
  capability: Capability,
  scope: CapabilityGrantScope,
) {
  return db.query.capabilityGrants.findMany({
    with: {
      user: { columns: { id: true, name: true, email: true, bio: true } },
    },
    where: and(eq(capabilityGrants.capability, capability), coversScope(scope)),
  });
}

/** Grants made at exactly this scope (not broader ones covering it), oldest first, each with its user. */
export async function listGrantsAtScope(
  db: ReadDb,
  scopeType: CapabilityGrantScopeType,
  scopeId: number,
) {
  return db.query.capabilityGrants.findMany({
    with: { user: { columns: { id: true, name: true, email: true } } },
    where: and(
      eq(capabilityGrants.scopeType, scopeType),
      eq(capabilityGrants.scopeId, scopeId),
    ),
    // id tiebreaker: createdAt alone can tie under Postgres.
    orderBy: [asc(capabilityGrants.createdAt), asc(capabilityGrants.id)],
  });
}

export async function insertGrant(
  db: DbOrTx,
  values: typeof capabilityGrants.$inferInsert,
) {
  await db.insert(capabilityGrants).values(values);
}

export async function deleteGrant(db: DbOrTx, id: number) {
  await db.delete(capabilityGrants).where(eq(capabilityGrants.id, id));
}
