import type { ReadDb } from "~/lib/db-context";
import { type TermKind } from "~/lib/db/schema";
import {
  createTrustedExcerpt,
  renderTrustedMarkdown,
} from "~/lib/trustedMarkdown";
import { POST_IMAGE_BASE_URL } from "~/lib/imagePaths";
import {
  countPublished,
  findPublishedPostBySlug,
  listPublished,
  listPublishedByAuthorLogin,
} from "~/lib/repositories/posts.server";
import { listPublishedPostsOfTerm } from "~/lib/repositories/terms.server";

/** Posts shown on a page of the post list. */
export const POSTS_PER_PAGE = 5;

/**
 * A post's body as visitors see it: sanitized HTML, safe to inject as-is.
 * Shared with the admin's preview so the two can't drift.
 */
export function renderPostBody(body: string): string {
  return renderTrustedMarkdown(body, { imageBaseUrl: POST_IMAGE_BASE_URL })
    .html;
}

/** How many words of a post an archive card shows. */
const EXCERPT_WORDS = 40;

export type PostSummary = {
  slug: string;
  title: string;
  publishedAt: Date;
  /** The byline, or null when the post has none. */
  authorName: string | null;
  /**
   * The WordPress login the post was imported under. The author archive at
   * `/author/:login` is keyed by it, so a post with none has no archive to
   * link to.
   */
  authorLogin: string | null;
  excerpt: string;
};

export type PublishedPost = Omit<PostSummary, "excerpt"> & {
  /** Sanitized HTML, safe to inject as-is. */
  html: string;
  /** Plain text for the page's description tags. */
  description: string;
};

type SummaryRow = {
  slug: string;
  title: string;
  body: string;
  publishedAt: Date | null;
  authorName: string | null;
  authorLogin: string | null;
};

function toSummary(row: SummaryRow): PostSummary {
  return {
    slug: row.slug,
    title: row.title,
    // The query only returns posts with a date.
    publishedAt: row.publishedAt!,
    authorName: row.authorName,
    authorLogin: row.authorLogin,
    excerpt: createTrustedExcerpt(row.body, EXCERPT_WORDS),
  };
}

export async function countPublishedPosts(db: ReadDb): Promise<number> {
  return countPublished(db);
}

/** One page of the post list, newest first. */
export async function listPublishedPosts(
  db: ReadDb,
  { limit, offset }: { limit: number; offset: number },
): Promise<PostSummary[]> {
  const rows = await listPublished(db, { limit, offset });
  return rows.map(toSummary);
}

export async function getPublishedPost(
  db: ReadDb,
  slug: string,
): Promise<(PublishedPost & { id: number }) | undefined> {
  const row = await findPublishedPostBySlug(db, slug);
  if (!row) return undefined;

  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    publishedAt: row.publishedAt!,
    authorName: row.authorName,
    authorLogin: row.authorLogin,
    html: renderPostBody(row.body),
    description: createTrustedExcerpt(row.body),
  };
}

/**
 * Just the date of a published post: what the old WordPress permalinks
 * (/2012/01/slug) are checked against.
 */
export async function getPublishedPostDate(
  db: ReadDb,
  slug: string,
): Promise<Date | undefined> {
  const row = await findPublishedPostBySlug(db, slug);
  return row?.publishedAt ?? undefined;
}

/**
 * The published posts carrying a tag or category, newest first, with the
 * term's name; undefined when there are none, so an archive can 404.
 */
export async function listPostsByTerm(
  db: ReadDb,
  kind: TermKind,
  slug: string,
): Promise<{ name: string; posts: PostSummary[] } | undefined> {
  const rows = await listPublishedPostsOfTerm(db, kind, slug);
  if (rows.length === 0) return undefined;

  return { name: rows[0].termName, posts: rows.map(toSummary) };
}

/** The published posts imported under a WordPress login, newest first. */
export async function listPostsByAuthorLogin(
  db: ReadDb,
  login: string,
): Promise<PostSummary[]> {
  const rows = await listPublishedByAuthorLogin(db, login);
  return rows.map(toSummary);
}
