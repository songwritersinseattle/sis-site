import { and, asc, count, desc, eq, isNotNull, ne, sql } from "drizzle-orm";
import type { DbOrTx, ReadDb } from "~/lib/db";
import { posts } from "~/lib/db/schema";

type PostValues = typeof posts.$inferInsert;

/** A draft has no date: only a post with one is public. */
export const isPublished = isNotNull(posts.publishedAt);

// Newest first. Posts on the same day keep a stable order by slug.
export const newestFirst = [desc(posts.publishedAt), asc(posts.slug)];

export const summaryColumns = {
  slug: posts.slug,
  title: posts.title,
  body: posts.body,
  publishedAt: posts.publishedAt,
  authorName: posts.authorName,
  authorLogin: posts.legacyAuthorLogin,
};

export async function findPostById(db: ReadDb, id: number) {
  const [post] = await db.select().from(posts).where(eq(posts.id, id)).limit(1);
  return post;
}

export async function findPublishedPostBySlug(db: ReadDb, slug: string) {
  const [post] = await db
    .select({ ...summaryColumns, id: posts.id })
    .from(posts)
    .where(and(eq(posts.slug, slug), isPublished))
    .limit(1);
  return post;
}

export async function countPublished(db: ReadDb) {
  const [row] = await db
    .select({ total: count() })
    .from(posts)
    .where(isPublished);
  return row.total;
}

export async function listPublished(
  db: ReadDb,
  { limit, offset }: { limit: number; offset: number },
) {
  return db
    .select(summaryColumns)
    .from(posts)
    .where(isPublished)
    .orderBy(...newestFirst)
    .limit(limit)
    .offset(offset);
}

export async function listPublishedByAuthorLogin(db: ReadDb, login: string) {
  return db
    .select(summaryColumns)
    .from(posts)
    .where(and(eq(posts.legacyAuthorLogin, login), isPublished))
    .orderBy(...newestFirst);
}

/** Every post for the admin list: drafts first, then newest. */
export async function listPostSummaries(db: ReadDb) {
  return db
    .select({
      id: posts.id,
      slug: posts.slug,
      title: posts.title,
      publishedAt: posts.publishedAt,
      authorName: posts.authorName,
      updatedAt: posts.updatedAt,
    })
    .from(posts)
    .orderBy(sql`${posts.publishedAt} desc nulls first`, asc(posts.title));
}

/** Posts whose body matches the regular expression, by title. */
export async function listPostsWithBodyMatching(
  db: ReadDb,
  pattern: string,
  excludeId?: number,
) {
  return db
    .select({ id: posts.id, title: posts.title })
    .from(posts)
    .where(
      and(
        sql`${posts.body} ~ ${pattern}`,
        excludeId === undefined ? undefined : ne(posts.id, excludeId),
      ),
    )
    .orderBy(asc(posts.title));
}

export async function insertPost(db: DbOrTx, values: PostValues) {
  const [post] = await db
    .insert(posts)
    .values(values)
    .returning({ id: posts.id });
  return post;
}

export async function updatePostById(
  db: DbOrTx,
  id: number,
  values: Partial<PostValues>,
) {
  await db.update(posts).set(values).where(eq(posts.id, id));
}

export async function deletePostById(db: DbOrTx, id: number) {
  await db.delete(posts).where(eq(posts.id, id));
}
