import { and, asc, eq, inArray } from "drizzle-orm";
import type { DbOrTx, ReadDb } from "~/lib/db";
import { eventHosts, user } from "~/lib/db/schema";

type HostValues = typeof eventHosts.$inferInsert;

export const hostUserColumns = {
  id: true,
  name: true,
  email: true,
  bio: true,
} as const;

// id tiebreaker: createdAt alone can tie under Postgres.
const oldestFirst = [asc(eventHosts.createdAt), asc(eventHosts.id)];

export async function listHostsOfEvent(db: ReadDb, eventId: number) {
  return db.query.eventHosts.findMany({
    with: { user: { columns: hostUserColumns } },
    where: eq(eventHosts.eventId, eventId),
    orderBy: oldestFirst,
  });
}

export async function listHostNames(db: ReadDb, eventIds: number[]) {
  return db
    .select({ eventId: eventHosts.eventId, name: user.name })
    .from(eventHosts)
    .innerJoin(user, eq(user.id, eventHosts.userId))
    .where(inArray(eventHosts.eventId, eventIds))
    .orderBy(...oldestFirst);
}

export async function findEventHost(
  db: ReadDb,
  eventId: number,
  userId: string,
) {
  return db.query.eventHosts.findFirst({
    where: and(eq(eventHosts.eventId, eventId), eq(eventHosts.userId, userId)),
  });
}

export async function findAnyEventHostingOfUser(db: ReadDb, userId: string) {
  return db.query.eventHosts.findFirst({
    where: eq(eventHosts.userId, userId),
  });
}

export async function insertEventHost(db: DbOrTx, values: HostValues) {
  await db.insert(eventHosts).values(values);
}

/** Adds these hosts, skipping any who already host the event. */
export async function insertEventHostsIfAbsent(db: DbOrTx, rows: HostValues[]) {
  await db.insert(eventHosts).values(rows).onConflictDoNothing();
}

export async function deleteEventHost(
  db: DbOrTx,
  eventId: number,
  userId: string,
) {
  await db
    .delete(eventHosts)
    .where(and(eq(eventHosts.eventId, eventId), eq(eventHosts.userId, userId)));
}
