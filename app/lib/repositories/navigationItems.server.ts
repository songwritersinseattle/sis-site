import { and, asc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { DbOrTx, ReadDb } from "~/lib/db";
import { navigationItems, pages } from "~/lib/db/schema";

type ItemValues = typeof navigationItems.$inferInsert;

const inOrder = [asc(navigationItems.position), asc(navigationItems.id)];

/** The entries of one submenu, or of the top level (`parentId` null). */
function siblingsOf(parentId: number | null) {
  return parentId === null
    ? isNull(navigationItems.parentId)
    : eq(navigationItems.parentId, parentId);
}

/** Every item in menu order, with what it needs to know about its page. */
export async function listItemsWithPages(db: ReadDb) {
  return db
    .select({
      item: navigationItems,
      pageTitle: pages.title,
      pageSlug: pages.slug,
      pagePublished: pages.published,
    })
    .from(navigationItems)
    .leftJoin(pages, eq(pages.id, navigationItems.pageId))
    .orderBy(...inOrder);
}

export async function findItemById(db: ReadDb, id: number) {
  const [item] = await db
    .select()
    .from(navigationItems)
    .where(eq(navigationItems.id, id))
    .limit(1);
  return item;
}

export async function listSiblings(db: ReadDb, parentId: number | null) {
  return db
    .select({ id: navigationItems.id, position: navigationItems.position })
    .from(navigationItems)
    .where(siblingsOf(parentId))
    .orderBy(...inOrder);
}

/** The position after the last item in a submenu (or the top level). */
export async function findEndPosition(db: ReadDb, parentId: number | null) {
  const [row] = await db
    .select({
      next: sql<number>`coalesce(max(${navigationItems.position}), -1) + 1`,
    })
    .from(navigationItems)
    .where(siblingsOf(parentId));
  return row.next;
}

/** How many menu items point at each page. */
export async function countItemsByPage(db: ReadDb) {
  return db
    .select({
      pageId: navigationItems.pageId,
      count: sql<number>`count(*)::int`,
    })
    .from(navigationItems)
    .where(isNotNull(navigationItems.pageId))
    .groupBy(navigationItems.pageId);
}

export async function countItemsOfPage(db: ReadDb, pageId: number) {
  return db.$count(navigationItems, eq(navigationItems.pageId, pageId));
}

export async function insertItem(db: DbOrTx, values: ItemValues) {
  const [item] = await db
    .insert(navigationItems)
    .values(values)
    .returning({ id: navigationItems.id });
  return item;
}

export async function updateItemById(
  db: DbOrTx,
  id: number,
  values: Partial<ItemValues>,
) {
  await db
    .update(navigationItems)
    .set(values)
    .where(eq(navigationItems.id, id));
}

/** Repositions an item only if it is still in that submenu. */
export async function updateSiblingPosition(
  db: DbOrTx,
  id: number,
  parentId: number | null,
  position: number,
) {
  await db
    .update(navigationItems)
    .set({ position })
    .where(and(eq(navigationItems.id, id), siblingsOf(parentId)));
}

export async function deleteItemById(db: DbOrTx, id: number) {
  await db.delete(navigationItems).where(eq(navigationItems.id, id));
}
