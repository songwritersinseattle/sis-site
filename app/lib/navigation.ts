/**
 * The shape of the site menu the navigation bar draws (#625): a tree of links
 * and submenus, built from the `navigation_items` table by
 * `getNavigation` (navigation.server.ts) and sent down by the root loader.
 *
 * `Title` is a string from the server. The bar adds a few entries of its own
 * (Log In, Messages, the account menu) whose titles are React nodes, so it
 * uses the same shapes with a wider title.
 */

/** The icons a link can name. Adding one means a line in NavigationBar's icon map too. */
export const NAVIGATION_ICON_NAMES = [
  "document",
  "heart",
  "instagram",
  "pencil",
  "video",
] as const;
export type NavigationIconName = (typeof NAVIGATION_ICON_NAMES)[number];

export function isNavigationIconName(name: string): name is NavigationIconName {
  return (NAVIGATION_ICON_NAMES as readonly string[]).includes(name);
}

type Decoration = {
  /** Beside the link's title. */
  icon?: NavigationIconName;
  /** Bold, in the brand colour: the one link a menu is partly there to promote. */
  highlight?: boolean;
  /** Who sees it: everyone when left out, or only signed-in members. */
  audience?: "members";
};

/** A link to a page, which gives its address and, unless `title` is set, its title. */
export type NavigationPageLink = Decoration & {
  page: { slug: string; title: string };
  title?: string;
};

/** A link to a path or an address anywhere. */
export type NavigationRawLink<Title = string> = Decoration & {
  path: string;
  title: Title;
};

export type NavigationLink<Title = string> =
  NavigationPageLink | NavigationRawLink<Title>;

export type NavigationSubmenuEntry<Title = string> =
  /** A line between two groups of links. */
  | { type: "divider" }
  /** Text in a submenu that isn't a link, like the account menu's "Signed in as". */
  | { type: "heading"; title: Title }
  | NavigationLink<Title>;

export type NavigationSubmenu<Title = string> = {
  type: "submenu";
  audience?: "members";
  title: Title;
  links: NavigationSubmenuEntry<Title>[];
};

export type NavigationDataItem<Title = string> =
  | (NavigationPageLink & { type: "link" })
  | (NavigationRawLink<Title> & { type: "link" })
  | NavigationSubmenu<Title>;

export type NavigationData<Title = string> = {
  items: NavigationDataItem<Title>[];
};
