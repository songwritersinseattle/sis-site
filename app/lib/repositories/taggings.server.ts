import { and, asc, eq, inArray } from "drizzle-orm";
import type { DbOrTx, ReadDb } from "~/lib/db";
import { taggings } from "~/lib/db/schema";

const ofPost = (postId: number) =>
  and(eq(taggings.recordType, "post"), eq(taggings.recordId, postId));

export async function listTermIdsOfPost(db: ReadDb, postId: number) {
  const rows = await db
    .select({ termId: taggings.termId })
    .from(taggings)
    .where(ofPost(postId))
    .orderBy(asc(taggings.termId));
  return rows.map((row) => row.termId);
}

export async function insertPostTaggings(
  db: DbOrTx,
  postId: number,
  termIds: number[],
) {
  await db.insert(taggings).values(
    termIds.map((termId) => ({
      recordType: "post" as const,
      recordId: postId,
      termId,
    })),
  );
}

export async function deleteTaggingsOfPost(db: DbOrTx, postId: number) {
  await db.delete(taggings).where(ofPost(postId));
}

export async function deletePostTaggings(
  db: DbOrTx,
  postId: number,
  termIds: number[],
) {
  await db
    .delete(taggings)
    .where(and(ofPost(postId), inArray(taggings.termId, termIds)));
}

/** Removes the source term from posts that already carry the target. */
export async function deleteOverlappingPostTaggings(
  db: DbOrTx,
  sourceTermId: number,
  targetTermId: number,
) {
  const alreadyTargeted = db
    .select({ recordId: taggings.recordId })
    .from(taggings)
    .where(
      and(eq(taggings.termId, targetTermId), eq(taggings.recordType, "post")),
    );
  await db
    .delete(taggings)
    .where(
      and(
        eq(taggings.termId, sourceTermId),
        eq(taggings.recordType, "post"),
        inArray(taggings.recordId, alreadyTargeted),
      ),
    );
}

/** Moves every tagging of the source term, of any record type, to the target. */
export async function retargetTaggings(
  db: DbOrTx,
  sourceTermId: number,
  targetTermId: number,
) {
  await db
    .update(taggings)
    .set({ termId: targetTermId })
    .where(eq(taggings.termId, sourceTermId));
}
