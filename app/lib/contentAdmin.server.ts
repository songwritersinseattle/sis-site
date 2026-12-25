import type { ReadDb } from "~/lib/db-context";
import { db, type DbOrTx } from "~/lib/db";
import { type RevisionType } from "~/lib/db/schema";
import {
  findPageById,
  listPagesWithBodyMatching,
  updatePageById,
} from "~/lib/repositories/pages.server";
import {
  findPostById,
  listPostsWithBodyMatching,
  updatePostById,
} from "~/lib/repositories/posts.server";
import {
  findRevisionOfRecord,
  insertRevision,
  listRevisionsOfRecord,
} from "~/lib/repositories/contentRevisions.server";

/**
 * What the page and post admins have in common: revisions, the slug being
 * taken, and finding the content that links to an address.
 */

/**
 * Adds a revision: a snapshot of a page's or post's title and body, signed by
 * whoever saved it. Call it inside the transaction that saved the record.
 */
export async function addRevision(
  dbOrTx: DbOrTx,
  revision: {
    recordType: RevisionType;
    recordId: number;
    title: string;
    body: string;
    authorUserId: string;
  },
): Promise<void> {
  await insertRevision(dbOrTx, revision);
}

/**
 * Whether a save changed what a revision records. A revision is a snapshot of
 * the title and body, so saving only a new slug, date or setting doesn't add
 * one: that would fill the history with identical copies.
 */
export function titleOrBodyChanged(
  before: { title: string; body: string },
  after: { title: string; body: string },
): boolean {
  return before.title !== after.title || before.body !== after.body;
}

/**
 * Whether an error is the database refusing a second page (or post) with the
 * same slug. The unique constraint is the check (a lookup first would race
 * it), so the action asks this of what it caught. Drizzle wraps the driver's
 * error, and the SQSTATE and constraint name are on its `cause`.
 */
export function isSlugTakenError(
  error: unknown,
  table: "pages" | "posts" = "pages",
): boolean {
  for (let e: unknown = error; e instanceof Error; e = e.cause) {
    const { code, constraint } = e as { code?: string; constraint?: string };
    if (code === "23505" && constraint === `${table}_slug_unique`) return true;
  }
  return false;
}

export type ContentLinkers = {
  pages: { id: number; title: string }[];
  posts: { id: number; title: string }[];
};

/**
 * The pages and posts whose body links to an address: a markdown link
 * `](/path)` or an `href="/path"`, with or without a fragment, query or the
 * site's own domain in front. `path` is a regular expression's source, for the
 * address with a leading slash; slugs are letters, digits, hyphens and
 * underscores (contentSlug.ts), so one goes in without escaping. `exclude` is
 * the record being edited, which may link to its own address.
 */
export async function findLinksToPath(
  dbOrTx: ReadDb,
  path: string,
  exclude: { pageId?: number; postId?: number } = {},
): Promise<ContentLinkers> {
  const pattern = String.raw`(\]\(|href=")(https?://(www\.)?songwritersinseattle\.com)?${path}([)#?"\s/]|$)`;
  const [linkingPages, linkingPosts] = await Promise.all([
    listPagesWithBodyMatching(dbOrTx, pattern, exclude.pageId),
    listPostsWithBodyMatching(dbOrTx, pattern, exclude.postId),
  ]);
  return { pages: linkingPages, posts: linkingPosts };
}

export type RevisionListItem = {
  id: number;
  title: string;
  body: string;
  createdAt: Date;
  /** Null for the import, and once the member who saved it is gone. */
  authorName: string | null;
};

/** A page's or post's revisions, newest first. Kept when the record is deleted. */
export async function listRevisions(
  dbOrTx: ReadDb,
  recordType: RevisionType,
  recordId: number,
): Promise<RevisionListItem[]> {
  return listRevisionsOfRecord(dbOrTx, recordType, recordId);
}

/** One revision of a record, with who saved it; undefined if it is another record's. */
export async function getRevision(
  dbOrTx: ReadDb,
  recordType: RevisionType,
  recordId: number,
  revisionId: number,
) {
  const revision = await findRevisionOfRecord(
    dbOrTx,
    recordType,
    recordId,
    revisionId,
  );
  return revision;
}

/**
 * Puts a record's title and body back as they were in one of its revisions,
 * and records that as a new revision signed by the editor: history only ever
 * grows, so a restore can itself be undone. Nothing else about the record
 * changes (its slug, whether it is published, a post's date and tags).
 *
 * Returns false, changing nothing, when the record already has that title and
 * body, so restoring the current version doesn't add a copy of it.
 */
export async function restoreRevision(
  recordType: RevisionType,
  recordId: number,
  revisionId: number,
  editorUserId: string,
  dbOrTx: DbOrTx = db,
): Promise<boolean> {
  return dbOrTx.transaction(async (tx) => {
    const revision = await getRevision(tx, recordType, recordId, revisionId);
    if (!revision) {
      throw new Error(
        `No revision ${revisionId} of ${recordType} ${recordId} to restore`,
      );
    }

    const current =
      recordType === "page"
        ? await findPageById(tx, recordId)
        : await findPostById(tx, recordId);
    if (!current) {
      throw new Error(`No ${recordType} ${recordId} to restore a revision of`);
    }
    if (!titleOrBodyChanged(current, revision)) return false;

    const values = { title: revision.title, body: revision.body };
    if (recordType === "page") {
      await updatePageById(tx, recordId, values);
    } else {
      await updatePostById(tx, recordId, values);
    }
    await addRevision(tx, {
      recordType,
      recordId,
      ...values,
      authorUserId: editorUserId,
    });
    return true;
  });
}
