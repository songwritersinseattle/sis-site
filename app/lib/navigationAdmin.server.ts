import { db, type DbOrTx } from "~/lib/db";
import type { ReadDb } from "~/lib/db-context";
import {
  navigationItems,
  type NavigationAudience,
  type NavigationItemKind,
} from "~/lib/db/schema";
import {
  deleteItemById,
  findEndPosition,
  findItemById,
  insertItem,
  listItemsWithPages,
  listSiblings,
  updateItemById,
  updateSiblingPosition,
} from "~/lib/repositories/navigationItems.server";
import { findPageById, listPageOptions } from "~/lib/repositories/pages.server";

/**
 * What the navigation admin edits for one item. A link has a `pageId` or a
 * `path`, never both; the rest of what an item can have depends on its kind
 * (see validateNavigationItem in the route). `parentId` is null for the top
 * level, or a submenu's id.
 */
export type NavigationItemValues = {
  kind: NavigationItemKind;
  parentId: number | null;
  label: string | null;
  pageId: number | null;
  path: string | null;
  audience: NavigationAudience;
  icon: string | null;
  highlight: boolean;
};

export type NavigationItemRow = typeof navigationItems.$inferSelect;

/** A menu item as the admin lists it: its page, and for a submenu what is in it. */
export type NavigationAdminItem = NavigationItemRow & {
  page: { title: string; slug: string; published: boolean } | null;
  children: NavigationAdminItem[];
};

/**
 * The whole menu, top level first and each submenu's entries inside it, in
 * the order the bar shows them. Unlike `getNavigation` it keeps what the bar
 * leaves out (a link to a page that isn't published), so it can be fixed.
 */
export async function getNavigationTree(
  dbOrTx: ReadDb,
): Promise<NavigationAdminItem[]> {
  const rows = await listItemsWithPages(dbOrTx);

  const items: NavigationAdminItem[] = rows.map((row) => ({
    ...row.item,
    page:
      row.pageTitle !== null &&
      row.pageSlug !== null &&
      row.pagePublished !== null
        ? {
            title: row.pageTitle,
            slug: row.pageSlug,
            published: row.pagePublished,
          }
        : null,
    children: [],
  }));
  const byId = new Map(items.map((item) => [item.id, item]));
  const top: NavigationAdminItem[] = [];
  for (const item of items) {
    const parent = item.parentId === null ? null : byId.get(item.parentId);
    (parent ? parent.children : top).push(item);
  }
  return top;
}

export async function getNavigationItem(
  dbOrTx: ReadDb,
  id: number,
): Promise<NavigationItemRow | undefined> {
  return findItemById(dbOrTx, id);
}

/** The pages a link can go to, for the picker. */
export async function listLinkablePages(dbOrTx: ReadDb) {
  return listPageOptions(dbOrTx);
}

export async function pageExists(dbOrTx: ReadDb, id: number): Promise<boolean> {
  return (await findPageById(dbOrTx, id)) !== undefined;
}

/** Adds an item at the end of its submenu (or the top level). */
export async function createNavigationItem(
  values: NavigationItemValues,
  dbOrTx: DbOrTx = db,
): Promise<{ id: number }> {
  return dbOrTx.transaction(async (tx) => {
    const item = await insertItem(tx, {
      ...values,
      position: await findEndPosition(tx, values.parentId),
    });
    return item;
  });
}

/**
 * Saves an item's fields, but not its kind: changing that would orphan what a
 * submenu holds. An item moved to another submenu goes to the end of it.
 */
export async function updateNavigationItem(
  id: number,
  values: Omit<NavigationItemValues, "kind">,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await dbOrTx.transaction(async (tx) => {
    const before = await getNavigationItem(tx, id);
    if (!before) throw new Error(`No navigation item ${id} to update`);
    await updateItemById(tx, id, {
      ...values,
      ...(values.parentId !== before.parentId
        ? { position: await findEndPosition(tx, values.parentId) }
        : {}),
    });
  });
}

/**
 * Moves an item one place up or down among the items beside it. The ones
 * beside it are renumbered 0, 1, 2… first, so it works however the positions
 * were left. At either end it does nothing, which a stale page can ask for.
 */
export async function moveNavigationItem(
  id: number,
  direction: "up" | "down",
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await dbOrTx.transaction(async (tx) => {
    const item = await getNavigationItem(tx, id);
    if (!item) throw new Error(`No navigation item ${id} to move`);

    const siblings = await listSiblings(tx, item.parentId);
    const order = siblings.map((s) => s.id);
    const index = order.indexOf(id);
    const swapWith = direction === "up" ? index - 1 : index + 1;
    if (swapWith >= 0 && swapWith < order.length) {
      [order[index], order[swapWith]] = [order[swapWith], order[index]];
    }
    for (const [position, siblingId] of order.entries()) {
      const current = siblings.find((s) => s.id === siblingId)!;
      if (current.position !== position) {
        await updateSiblingPosition(tx, siblingId, item.parentId, position);
      }
    }
  });
}

/** Deletes an item, and what is in it if it's a submenu (they cascade). */
export async function deleteNavigationItem(
  id: number,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await deleteItemById(dbOrTx, id);
}
