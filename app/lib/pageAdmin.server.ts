import {
  addRevision,
  findLinksToPath,
  titleOrBodyChanged,
  type ContentLinkers,
} from "~/lib/contentAdmin.server";
import { db, type DbOrTx } from "~/lib/db";
import type { ReadDb } from "~/lib/db-context";
import {
  countItemsByPage,
  countItemsOfPage,
} from "~/lib/repositories/navigationItems.server";
import {
  deletePageById,
  findPageById,
  insertPage,
  listPageSummaries,
  updatePageById,
} from "~/lib/repositories/pages.server";

/** What the admin form edits. The cover image is kept as it is, not edited. */
export type PageValues = {
  slug: string;
  title: string;
  body: string;
  published: boolean;
  showTableOfContents: boolean;
};

export type PageListItem = {
  id: number;
  slug: string;
  title: string;
  published: boolean;
  updatedAt: Date;
  /** How many menu entries link to it: deleting it needs them gone first. */
  menuItemCount: number;
};

export async function listPages(dbOrTx: ReadDb): Promise<PageListItem[]> {
  const [rows, menuCounts] = await Promise.all([
    listPageSummaries(dbOrTx),
    // Counted apart from the pages, not in a subquery: a column inside a
    // correlated subquery in a single-table select renders unqualified, and
    // `id` would then mean the inner table's.
    countItemsByPage(dbOrTx),
  ]);
  const menuItemCount = new Map(menuCounts.map((c) => [c.pageId, c.count]));
  return rows.map((row) => ({
    ...row,
    menuItemCount: menuItemCount.get(row.id) ?? 0,
  }));
}

export async function getPage(dbOrTx: ReadDb, id: number) {
  return findPageById(dbOrTx, id);
}

/**
 * Creates a page and its first revision. `authorUserId` is who saved it, kept
 * on the revision.
 */
export async function createPage(
  values: PageValues,
  authorUserId: string,
  dbOrTx: DbOrTx = db,
): Promise<{ id: number }> {
  return dbOrTx.transaction(async (tx) => {
    const page = await insertPage(tx, values);
    await addRevision(tx, {
      recordType: "page",
      recordId: page.id,
      title: values.title,
      body: values.body,
      authorUserId,
    });
    return page;
  });
}

/**
 * Saves a page. A revision is a snapshot of the title and body, so one is
 * added only when either changed: saving a new slug or toggling "published"
 * doesn't clutter the history with identical copies.
 */
export async function updatePage(
  id: number,
  values: PageValues,
  authorUserId: string,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await dbOrTx.transaction(async (tx) => {
    const before = await findPageById(tx, id);
    if (!before) throw new Error(`No page ${id} to update`);

    await updatePageById(tx, id, values);

    if (titleOrBodyChanged(before, values)) {
      await addRevision(tx, {
        recordType: "page",
        recordId: id,
        title: values.title,
        body: values.body,
        authorUserId,
      });
    }
  });
}

/**
 * Deletes a page, unless the menu links to it: the foreign key refuses that
 * (so a menu entry never silently vanishes), and this says so in words first.
 * Its revisions are kept.
 */
export async function deletePage(
  id: number,
  dbOrTx: DbOrTx = db,
): Promise<{ deleted: true } | { deleted: false; menuItemCount: number }> {
  const menuItemCount = await countItemsOfPage(dbOrTx, id);
  if (menuItemCount > 0) return { deleted: false, menuItemCount };
  await deletePageById(dbOrTx, id);
  return { deleted: true };
}

export type PageLinkers = ContentLinkers;

/**
 * The other pages and posts whose body links to `/slug`. Changing the slug
 * breaks those links (the menu is not among them: it links by page id).
 * `excludePageId` is the page itself, which may link to its own address.
 */
export async function findLinksToSlug(
  dbOrTx: ReadDb,
  slug: string,
  excludePageId?: number,
): Promise<PageLinkers> {
  return findLinksToPath(dbOrTx, `/${slug}`, { pageId: excludePageId });
}
