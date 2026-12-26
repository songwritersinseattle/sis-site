import type { AbilitySubject, AppAbility } from "~/lib/abilities";

type AdminTab = {
  path: string;
  title: string;
  subject: AbilitySubject;
  /** Set on a tab whose path is a prefix of its siblings'. */
  end?: boolean;
};

// Each group is one item in the Admin menu and one row of tabs. A moderation
// queue sits with the thing it moderates.
const GROUPS: { base: string; title: string; tabs: AdminTab[] }[] = [
  {
    base: "/admin/classifieds",
    title: "Classifieds",
    tabs: [
      {
        path: "/admin/classifieds/categories",
        title: "Categories",
        subject: "ClassifiedCategory",
      },
      { path: "/admin/classifieds/reports", title: "Reports", subject: "User" },
    ],
  },
  {
    base: "/admin/cms",
    title: "CMS",
    tabs: [
      { path: "/admin/cms/pages", title: "Pages", subject: "Page" },
      { path: "/admin/cms/posts", title: "Posts", subject: "Post" },
      {
        path: "/admin/cms/navigation",
        title: "Navigation",
        subject: "NavigationItem",
      },
      {
        path: "/admin/cms/terms",
        title: "Tags and categories",
        subject: "Term",
      },
      { path: "/admin/cms/banners", title: "Banners", subject: "Banner" },
    ],
  },
  {
    base: "/admin/events",
    title: "Events",
    tabs: [
      {
        path: "/admin/events",
        title: "Events",
        subject: "EventSeries",
        end: true,
      },
      { path: "/admin/events/series", title: "Series", subject: "EventSeries" },
      {
        path: "/admin/events/categories",
        title: "Categories",
        subject: "EventCategory",
      },
      { path: "/admin/events/coupons", title: "Coupons", subject: "Coupon" },
      { path: "/admin/events/comments", title: "Comments", subject: "User" },
    ],
  },
  {
    base: "/admin/users",
    title: "Users",
    tabs: [
      { path: "/admin/users", title: "Users", subject: "User", end: true },
      {
        path: "/admin/users/message-reports",
        title: "Message Reports",
        subject: "User",
      },
    ],
  },
];

/** The admin groups this user can use, each with only the tabs they can manage. */
export function adminGroups(ability: AppAbility) {
  return GROUPS.map((group) => ({
    ...group,
    tabs: group.tabs.filter(({ subject }) => ability.canAll("manage", subject)),
  })).filter((group) => group.tabs.length > 0);
}

/** The Admin menu: each group, linked to the first tab the user can open. */
export function adminLinks(ability: AppAbility) {
  return adminGroups(ability).map(({ title, tabs }) => ({
    path: tabs[0]!.path,
    title,
  }));
}
