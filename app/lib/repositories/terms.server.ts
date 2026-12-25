import { and, asc, eq, ne, sql } from "drizzle-orm";
import type { DbOrTx, ReadDb } from "~/lib/db";
import { posts, taggings, terms, type TermKind } from "~/lib/db/schema";
import { isPublished, newestFirst, summaryColumns } from "./posts.server";

type TermValues = typeof terms.$inferInsert;

const withPostCount = {
  id: terms.id,
  kind: terms.kind,
  slug: terms.slug,
  name: terms.name,
  postCount: sql<number>`count(${taggings.id})::int`,
};

const postTaggings = and(
  eq(taggings.termId, terms.id),
  eq(taggings.recordType, "post"),
);

export async function findTermById(db: ReadDb, id: number) {
  const [term] = await db.select().from(terms).where(eq(terms.id, id));
  return term;
}

export async function listTermOptions(db: ReadDb) {
  return db
    .select({ id: terms.id, kind: terms.kind, name: terms.name })
    .from(terms)
    .orderBy(asc(terms.kind), asc(terms.name));
}

export async function listTermsWithPostCounts(db: ReadDb) {
  return db
    .select(withPostCount)
    .from(terms)
    .leftJoin(taggings, postTaggings)
    .groupBy(terms.id)
    .orderBy(asc(terms.kind), asc(terms.name));
}

export async function findTermWithPostCount(db: ReadDb, id: number) {
  const [term] = await db
    .select(withPostCount)
    .from(terms)
    .leftJoin(taggings, postTaggings)
    .where(eq(terms.id, id))
    .groupBy(terms.id);
  return term;
}

/** The other terms of the same kind, by name. */
export async function listOtherTermsOfKind(
  db: ReadDb,
  term: { id: number; kind: TermKind },
) {
  return db
    .select({ id: terms.id, name: terms.name })
    .from(terms)
    .where(and(eq(terms.kind, term.kind), ne(terms.id, term.id)))
    .orderBy(asc(terms.name));
}

/** Published posts carrying the term, newest first, each with its name. */
export async function listPublishedPostsOfTerm(
  db: ReadDb,
  kind: TermKind,
  slug: string,
) {
  return db
    .select({ ...summaryColumns, termName: terms.name })
    .from(terms)
    .innerJoin(taggings, eq(taggings.termId, terms.id))
    .innerJoin(
      posts,
      and(eq(posts.id, taggings.recordId), eq(taggings.recordType, "post")),
    )
    .where(and(eq(terms.kind, kind), eq(terms.slug, slug), isPublished))
    .orderBy(...newestFirst);
}

export async function insertTerm(db: DbOrTx, values: TermValues) {
  const [term] = await db
    .insert(terms)
    .values(values)
    .returning({ id: terms.id });
  return term;
}

/** Returns the rows updated: none if there is no such term. */
export async function updateTermById(
  db: DbOrTx,
  id: number,
  values: Partial<TermValues>,
) {
  return db
    .update(terms)
    .set(values)
    .where(eq(terms.id, id))
    .returning({ id: terms.id });
}

export async function deleteTermById(db: DbOrTx, id: number) {
  await db.delete(terms).where(eq(terms.id, id));
}
