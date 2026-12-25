import { and, asc, eq } from "drizzle-orm";
import type { DbOrTx, ReadDb } from "~/lib/db";
import { eventSeriesHosts } from "~/lib/db/schema";
import { hostUserColumns } from "./eventHosts.server";

const forHost = (seriesId: number, userId: string) =>
  and(
    eq(eventSeriesHosts.seriesId, seriesId),
    eq(eventSeriesHosts.userId, userId),
  );

export async function listHostsOfSeries(db: ReadDb, seriesId: number) {
  return db.query.eventSeriesHosts.findMany({
    with: { user: { columns: hostUserColumns } },
    where: eq(eventSeriesHosts.seriesId, seriesId),
    // id tiebreaker: createdAt alone can tie under Postgres.
    orderBy: [asc(eventSeriesHosts.createdAt), asc(eventSeriesHosts.id)],
  });
}

export async function findSeriesHost(
  db: ReadDb,
  seriesId: number,
  userId: string,
) {
  return db.query.eventSeriesHosts.findFirst({
    where: forHost(seriesId, userId),
  });
}

export async function findAnySeriesHostingOfUser(db: ReadDb, userId: string) {
  return db.query.eventSeriesHosts.findFirst({
    where: eq(eventSeriesHosts.userId, userId),
  });
}

export async function insertSeriesHost(
  db: DbOrTx,
  values: typeof eventSeriesHosts.$inferInsert,
) {
  await db.insert(eventSeriesHosts).values(values);
}

export async function deleteSeriesHost(
  db: DbOrTx,
  seriesId: number,
  userId: string,
) {
  await db.delete(eventSeriesHosts).where(forHost(seriesId, userId));
}
