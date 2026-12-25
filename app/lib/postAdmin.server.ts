import {
  addRevision,
  findLinksToPath,
  titleOrBodyChanged,
  type ContentLinkers,
} from "~/lib/contentAdmin.server";
import { db, type DbOrTx } from "~/lib/db";
import type { ReadDb } from "~/lib/db-context";
import { type TermKind } from "~/lib/db/schema";
import type { UserSearchResult } from "~/lib/users.server";
import {
  deletePostById,
  findPostById,
  insertPost,
  listPostSummaries,
  updatePostById,
} from "~/lib/repositories/posts.server";
import {
  deletePostTaggings,
  deleteTaggingsOfPost,
  insertPostTaggings,
  listTermIdsOfPost,
} from "~/lib/repositories/taggings.server";
import { listTermOptions } from "~/lib/repositories/terms.server";
import { findUserSummary } from "~/lib/repositories/user.server";

/**
 * What the post admin edits. `publishedAt` is null for a draft, and a day
 * (midnight UTC) otherwise, as the imported posts' dates are. `authorName` is
 * the byline the site shows; the cover image and the WordPress login the post
 * was imported under are kept as they are, not edited.
 */
export type PostValues = {
  slug: string;
  title: string;
  body: string;
  publishedAt: Date | null;
  authorUserId: string | null;
  authorName: string | null;
  termIds: number[];
};

export type PostListItem = {
  id: number;
  slug: string;
  title: string;
  publishedAt: Date | null;
  authorName: string | null;
  updatedAt: Date;
};

export type TermOption = { id: number; kind: TermKind; name: string };

/** Drafts first, then newest first: what an editor is most likely to want. */
export async function listPosts(dbOrTx: ReadDb): Promise<PostListItem[]> {
  return listPostSummaries(dbOrTx);
}

export async function getPost(dbOrTx: ReadDb, id: number) {
  return findPostById(dbOrTx, id);
}

/** Every tag and category, for the pickers. */
export async function listTerms(dbOrTx: ReadDb): Promise<TermOption[]> {
  return listTermOptions(dbOrTx);
}

export async function getPostTermIds(
  dbOrTx: ReadDb,
  postId: number,
): Promise<number[]> {
  return listTermIdsOfPost(dbOrTx, postId);
}

/** The member a post is credited to, as the author picker shows them. */
export async function getAuthorSummary(
  dbOrTx: ReadDb,
  userId: string,
): Promise<UserSearchResult | undefined> {
  return findUserSummary(dbOrTx, userId);
}

/** Makes the post's tags and categories exactly `termIds`. */
async function setPostTerms(
  tx: DbOrTx,
  postId: number,
  termIds: number[],
): Promise<void> {
  const wanted = new Set(termIds);
  const current = await getPostTermIds(tx, postId);
  const stale = current.filter((id) => !wanted.has(id));
  if (stale.length > 0) {
    await deletePostTaggings(tx, postId, stale);
  }
  const missing = [...wanted].filter((id) => !current.includes(id));
  if (missing.length > 0) {
    await insertPostTaggings(tx, postId, missing);
  }
}

/**
 * Creates a post, its tags and categories, and its first revision.
 * `editorUserId` is who saved it, kept on the revision (the post's author is
 * `values.authorUserId`, which may be someone else).
 */
export async function createPost(
  values: PostValues,
  editorUserId: string,
  dbOrTx: DbOrTx = db,
): Promise<{ id: number }> {
  return dbOrTx.transaction(async (tx) => {
    const { termIds, ...columns } = values;
    const post = await insertPost(tx, columns);
    await setPostTerms(tx, post.id, termIds);
    await addRevision(tx, {
      recordType: "post",
      recordId: post.id,
      title: values.title,
      body: values.body,
      authorUserId: editorUserId,
    });
    return post;
  });
}

/**
 * Saves a post. A revision is added only when the title or body changed.
 *
 * The WordPress login the post was imported under keys the author archive
 * and the link on the byline. It is kept while the byline stays what it was,
 * and dropped when the byline changes: a different name linking to the
 * previous author's archive would credit the wrong person.
 */
export async function updatePost(
  id: number,
  values: PostValues,
  editorUserId: string,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await dbOrTx.transaction(async (tx) => {
    const before = await findPostById(tx, id);
    if (!before) throw new Error(`No post ${id} to update`);

    const { termIds, ...columns } = values;
    await updatePostById(tx, id, {
      ...columns,
      ...(before.authorName !== values.authorName
        ? { legacyAuthorLogin: null }
        : {}),
    });
    await setPostTerms(tx, id, termIds);

    if (titleOrBodyChanged(before, values)) {
      await addRevision(tx, {
        recordType: "post",
        recordId: id,
        title: values.title,
        body: values.body,
        authorUserId: editorUserId,
      });
    }
  });
}

/**
 * Deletes a post and its tags and categories (taggings have no foreign key to
 * the post, so they go in the same transaction). Its revisions are kept.
 */
export async function deletePost(
  id: number,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await dbOrTx.transaction(async (tx) => {
    await deleteTaggingsOfPost(tx, id);
    await deletePostById(tx, id);
  });
}

/**
 * The pages and posts that link to this post: by `/posts/slug`, or by the
 * WordPress permalink `/2011/08/slug` that the old links on the site still
 * use. `excludePostId` is the post itself.
 */
export async function findLinksToPost(
  dbOrTx: ReadDb,
  slug: string,
  excludePostId?: number,
): Promise<ContentLinkers> {
  return findLinksToPath(dbOrTx, String.raw`/(posts/|\d{4}/\d{2}/)${slug}`, {
    postId: excludePostId,
  });
}
