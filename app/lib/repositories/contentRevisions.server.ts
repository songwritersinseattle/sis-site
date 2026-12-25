import { and, desc, eq } from "drizzle-orm";
import type { DbOrTx, ReadDb } from "~/lib/db";
import { contentRevisions, user } from "~/lib/db/schema";

type RecordType = (typeof contentRevisions.$inferSelect)["recordType"];

const withAuthorName = {
  id: contentRevisions.id,
  title: contentRevisions.title,
  body: contentRevisions.body,
  createdAt: contentRevisions.createdAt,
  authorName: user.name,
};

const ofRecord = (recordType: RecordType, recordId: number) =>
  and(
    eq(contentRevisions.recordType, recordType),
    eq(contentRevisions.recordId, recordId),
  );

/** A record's revisions, newest first, with who saved each. */
export async function listRevisionsOfRecord(
  db: ReadDb,
  recordType: RecordType,
  recordId: number,
) {
  return db
    .select(withAuthorName)
    .from(contentRevisions)
    .leftJoin(user, eq(user.id, contentRevisions.authorUserId))
    .where(ofRecord(recordType, recordId))
    .orderBy(desc(contentRevisions.createdAt), desc(contentRevisions.id));
}

/** One revision, only if it belongs to this record. */
export async function findRevisionOfRecord(
  db: ReadDb,
  recordType: RecordType,
  recordId: number,
  revisionId: number,
) {
  const [revision] = await db
    .select(withAuthorName)
    .from(contentRevisions)
    .leftJoin(user, eq(user.id, contentRevisions.authorUserId))
    .where(
      and(eq(contentRevisions.id, revisionId), ofRecord(recordType, recordId)),
    )
    .limit(1);
  return revision;
}

export async function insertRevision(
  db: DbOrTx,
  values: typeof contentRevisions.$inferInsert,
) {
  await db.insert(contentRevisions).values(values);
}
