import { and, asc, eq, ne, sql } from "drizzle-orm";
import type { DbOrTx, ReadDb } from "~/lib/db";
import { pages } from "~/lib/db/schema";

type PageValues = typeof pages.$inferInsert;

export async function findPageById(db: ReadDb, id: number) {
  const [page] = await db.select().from(pages).where(eq(pages.id, id)).limit(1);
  return page;
}

export async function findPublishedPageBySlug(db: ReadDb, slug: string) {
  const [page] = await db
    .select()
    .from(pages)
    .where(and(eq(pages.slug, slug), eq(pages.published, true)))
    .limit(1);
  return page;
}

export async function listPageSummaries(db: ReadDb) {
  return db
    .select({
      id: pages.id,
      slug: pages.slug,
      title: pages.title,
      published: pages.published,
      updatedAt: pages.updatedAt,
    })
    .from(pages)
    .orderBy(asc(pages.title), asc(pages.id));
}

export async function listPageOptions(db: ReadDb) {
  return db
    .select({
      id: pages.id,
      title: pages.title,
      slug: pages.slug,
      published: pages.published,
    })
    .from(pages)
    .orderBy(asc(pages.title));
}

/** Pages whose body matches the regular expression, by title. */
export async function listPagesWithBodyMatching(
  db: ReadDb,
  pattern: string,
  excludeId?: number,
) {
  return db
    .select({ id: pages.id, title: pages.title })
    .from(pages)
    .where(
      and(
        sql`${pages.body} ~ ${pattern}`,
        excludeId === undefined ? undefined : ne(pages.id, excludeId),
      ),
    )
    .orderBy(asc(pages.title));
}

export async function insertPage(db: DbOrTx, values: PageValues) {
  const [page] = await db
    .insert(pages)
    .values(values)
    .returning({ id: pages.id });
  return page;
}

export async function updatePageById(
  db: DbOrTx,
  id: number,
  values: Partial<PageValues>,
) {
  await db.update(pages).set(values).where(eq(pages.id, id));
}

export async function deletePageById(db: DbOrTx, id: number) {
  await db.delete(pages).where(eq(pages.id, id));
}
