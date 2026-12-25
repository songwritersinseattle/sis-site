import {
  findLinksToPath,
  type ContentLinkers,
} from "~/lib/contentAdmin.server";
import { db, type DbOrTx } from "~/lib/db";
import type { ReadDb } from "~/lib/db-context";
import { type TermKind } from "~/lib/db/schema";
import {
  deleteOverlappingPostTaggings,
  retargetTaggings,
} from "~/lib/repositories/taggings.server";
import {
  deleteTermById,
  findTermById,
  findTermWithPostCount,
  insertTerm,
  listOtherTermsOfKind,
  listTermsWithPostCounts,
  updateTermById,
} from "~/lib/repositories/terms.server";

/** What the term admin edits. A term's kind is chosen once, when it is made. */
export type TermValues = { slug: string; name: string };

export type TermListItem = {
  id: number;
  kind: TermKind;
  slug: string;
  name: string;
  /** How many posts carry it. */
  postCount: number;
};

/** Every tag and category, with how many posts use it, by kind and name. */
export async function listTermsWithCounts(
  dbOrTx: ReadDb,
): Promise<TermListItem[]> {
  return listTermsWithPostCounts(dbOrTx);
}

export async function getTerm(
  dbOrTx: ReadDb,
  id: number,
): Promise<TermListItem | undefined> {
  return findTermWithPostCount(dbOrTx, id);
}

export async function createTerm(
  kind: TermKind,
  values: TermValues,
  dbOrTx: DbOrTx = db,
): Promise<{ id: number }> {
  const term = await insertTerm(dbOrTx, { kind, ...values });
  return term;
}

export async function updateTerm(
  id: number,
  values: TermValues,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  const updated = await updateTermById(dbOrTx, id, values);
  if (updated.length === 0) throw new Error(`No term ${id} to update`);
}

/** A tag or category can't share a kind and slug with another one. */
export function isTermSlugTakenError(error: unknown): boolean {
  for (let e: unknown = error; e instanceof Error; e = e.cause) {
    const { code, constraint } = e as { code?: string; constraint?: string };
    if (code === "23505" && constraint === "terms_kind_slug_unique") {
      return true;
    }
  }
  return false;
}

/**
 * Merges `sourceId` into `targetId`: every post tagged with the source is
 * tagged with the target instead, and the source is deleted. A post that
 * already has both keeps the target once. Only terms of the same kind merge,
 * since a tag and a category are shown in different places.
 */
export async function mergeTerms(
  sourceId: number,
  targetId: number,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  if (sourceId === targetId) {
    throw new Error("A term can't be merged into itself");
  }
  await dbOrTx.transaction(async (tx) => {
    const source = await findTermById(tx, sourceId);
    const target = await findTermById(tx, targetId);
    if (!source || !target) throw new Error("No such term to merge");
    if (source.kind !== target.kind) {
      throw new Error("Only a tag into a tag, or a category into a category");
    }

    // The posts that already have the target: their source tagging would
    // collide with the one they have, so it is simply dropped.
    await deleteOverlappingPostTaggings(tx, sourceId, targetId);
    await retargetTaggings(tx, sourceId, targetId);
    await deleteTermById(tx, sourceId);
  });
}

/** Deletes a term; its taggings go with it (they cascade). */
export async function deleteTerm(id: number, dbOrTx: DbOrTx = db) {
  await deleteTermById(dbOrTx, id);
}

/** The terms a term can be merged into: the others of its kind. */
export async function listMergeTargets(
  dbOrTx: ReadDb,
  term: { id: number; kind: TermKind },
): Promise<{ id: number; name: string }[]> {
  return listOtherTermsOfKind(dbOrTx, term);
}

/** The pages and posts that link to a term's archive, `/tag/slug`. */
export async function findLinksToTerm(
  dbOrTx: ReadDb,
  kind: TermKind,
  slug: string,
): Promise<ContentLinkers> {
  return findLinksToPath(dbOrTx, `/${kind}/${slug}`);
}
