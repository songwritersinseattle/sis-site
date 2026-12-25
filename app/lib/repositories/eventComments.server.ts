import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import type { DbOrTx, ReadDb } from "~/lib/db";
import { eventComments } from "~/lib/db/schema";

// id tiebreaker: Postgres's now() is fixed for the whole transaction, so
// comments written together can share a createdAt; id keeps insertion order.
const oldestFirst = [asc(eventComments.createdAt), asc(eventComments.id)];

const visibleOn = (eventId: number) =>
  and(
    eq(eventComments.eventId, eventId),
    ne(eventComments.moderationStatus, "hidden"),
  );

export async function findCommentById(db: ReadDb, id: number) {
  return db.query.eventComments.findFirst({
    where: eq(eventComments.id, id),
  });
}

/** An event's comments, hidden ones included, with their authors. */
export async function listCommentsOfEvent(db: ReadDb, eventId: number) {
  return db.query.eventComments.findMany({
    columns: {
      id: true,
      parentCommentId: true,
      body: true,
      createdAt: true,
      moderationStatus: true,
    },
    with: { author: { columns: { id: true, name: true } } },
    where: eq(eventComments.eventId, eventId),
    orderBy: oldestFirst,
  });
}

/** An event's visible comments, with who wrote each and how to reach them. */
export async function listThreadParticipantRows(db: ReadDb, eventId: number) {
  return db.query.eventComments.findMany({
    columns: { id: true, parentCommentId: true, userId: true },
    with: { author: { columns: { name: true, email: true } } },
    where: visibleOn(eventId),
  });
}

export async function listCommentsForModeration(db: ReadDb, ids: number[]) {
  return db.query.eventComments.findMany({
    columns: { id: true, body: true, moderationStatus: true, createdAt: true },
    with: {
      author: { columns: { id: true, name: true, email: true, banned: true } },
      event: { columns: { id: true, title: true } },
    },
    where: inArray(eventComments.id, ids),
    orderBy: oldestFirst,
  });
}

export async function countVisibleComments(db: ReadDb, eventId: number) {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(eventComments)
    .where(visibleOn(eventId));
  return row.count;
}

export async function insertComment(
  db: DbOrTx,
  values: typeof eventComments.$inferInsert,
) {
  const [comment] = await db.insert(eventComments).values(values).returning();
  return comment;
}

export async function updateComment(
  db: DbOrTx,
  id: number,
  values: Partial<typeof eventComments.$inferInsert>,
) {
  await db.update(eventComments).set(values).where(eq(eventComments.id, id));
}
