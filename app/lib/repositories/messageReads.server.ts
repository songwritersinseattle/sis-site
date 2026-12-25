import { and, eq } from "drizzle-orm";
import type { DbOrTx, ReadDb } from "~/lib/db";
import { messageReads } from "~/lib/db/schema";

export async function findRead(
  db: ReadDb,
  messageId: number,
  participantId: number,
) {
  return db.query.messageReads.findFirst({
    where: and(
      eq(messageReads.messageId, messageId),
      eq(messageReads.participantId, participantId),
    ),
  });
}

export async function insertReads(
  db: DbOrTx,
  rows: (typeof messageReads.$inferInsert)[],
) {
  await db.insert(messageReads).values(rows);
}
