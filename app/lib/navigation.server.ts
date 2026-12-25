import type { ReadDb } from "~/lib/db-context";
import {
  isNavigationIconName,
  type NavigationData,
  type NavigationDataItem,
  type NavigationLink,
  type NavigationSubmenuEntry,
} from "~/lib/navigation";
import { listItemsWithPages } from "~/lib/repositories/navigationItems.server";

type Row = {
  id: number;
  parentId: number | null;
  kind: "link" | "submenu" | "divider" | "heading";
  label: string | null;
  path: string | null;
  audience: "everyone" | "members";
  icon: string | null;
  highlight: boolean;
  /** The page a link goes to, when it goes to one that is published. */
  page: { slug: string; title: string } | null;
  /** Whether the link names a page at all, published or not. */
  hasPage: boolean;
};

/** The optional bits of a link, left out entirely when they're not set. */
function decoration(row: Row) {
  return {
    ...(row.icon && isNavigationIconName(row.icon) ? { icon: row.icon } : {}),
    ...(row.highlight ? { highlight: true } : {}),
    ...(row.audience === "members" ? { audience: "members" as const } : {}),
  };
}

/** A link row as the bar draws it; undefined for a link to a page that isn't public. */
function toLink(row: Row): NavigationLink | undefined {
  if (row.hasPage) {
    if (!row.page) return undefined;
    return {
      page: row.page,
      ...(row.label ? { title: row.label } : {}),
      ...decoration(row),
    };
  }
  if (row.path === null || row.label === null) return undefined;
  return { path: row.path, title: row.label, ...decoration(row) };
}

/**
 * The site menu from `navigation_items`, as the navigation bar draws it.
 *
 * A link to a page that isn't published is left out, as a link to a missing
 * page always was. Entries only members see are kept: the bar hides them for
 * a visitor who isn't signed in, and this response is the same for everyone.
 * The tree is as deep as the bar draws it: submenus at the top, links, dividers
 * and headings inside them. Anything else in the table isn't shown.
 */
export async function getNavigation(db: ReadDb): Promise<NavigationData> {
  const rows: Row[] = (await listItemsWithPages(db)).map(
    ({ item: r, ...page }) => ({
      id: r.id,
      parentId: r.parentId,
      kind: r.kind,
      label: r.label,
      path: r.path,
      audience: r.audience,
      icon: r.icon,
      highlight: r.highlight,
      hasPage: r.pageId !== null,
      page:
        page.pagePublished && page.pageSlug !== null && page.pageTitle !== null
          ? { slug: page.pageSlug, title: page.pageTitle }
          : null,
    }),
  );

  const childrenOf = (parentId: number | null) =>
    rows.filter((row) => row.parentId === parentId);

  const items: NavigationDataItem[] = [];
  for (const row of childrenOf(null)) {
    if (row.kind === "link") {
      const link = toLink(row);
      if (link) items.push({ type: "link", ...link });
    } else if (row.kind === "submenu" && row.label !== null) {
      const links: NavigationSubmenuEntry[] = [];
      for (const child of childrenOf(row.id)) {
        if (child.kind === "divider") {
          links.push({ type: "divider" });
        } else if (child.kind === "heading" && child.label !== null) {
          links.push({ type: "heading", title: child.label });
        } else if (child.kind === "link") {
          const link = toLink(child);
          if (link) links.push(link);
        }
      }
      items.push({
        type: "submenu",
        title: row.label,
        links,
        ...(row.audience === "members" ? { audience: "members" as const } : {}),
      });
    }
  }
  return { items };
}
