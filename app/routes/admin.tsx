import { requireCanAllMiddleware } from "~/lib/auth-middleware";
import { getAbility } from "~/lib/ability.server";
import { SidebarLayout, type SidebarLink } from "~/components/SidebarLayout";
import { Route } from "./+types/admin";

// authMiddleware already ran as part of root.tsx's middleware chain — no
// need to load the session a second time here.
export const middleware = [requireCanAllMiddleware("access", "Admin")];

export async function loader({ context }: Route.LoaderArgs) {
  const ability = await getAbility(context);
  return {
    canManageUsers: ability.canAll("manage", "User"),
    canManageAllSeries: ability.canAll("manage", "EventSeries"),
    canManageBanners: ability.canAll("manage", "Banner"),
    canManageClassifiedCategories: ability.canAll(
      "manage",
      "ClassifiedCategory",
    ),
    canManageEventCategories: ability.canAll("manage", "EventCategory"),
    canManageCoupons: ability.canAll("manage", "Coupon"),
    canManagePages: ability.canAll("manage", "Page"),
    canManagePosts: ability.canAll("manage", "Post"),
    canManageTerms: ability.canAll("manage", "Term"),
    canManageNavigation: ability.canAll("manage", "NavigationItem"),
  };
}

export function meta(_args: Route.MetaArgs) {
  return [{ title: "Admin – Songwriters in Seattle" }];
}

export default function AdminLayout({ loaderData }: Route.ComponentProps) {
  const {
    canManageUsers,
    canManageAllSeries,
    canManageBanners,
    canManageClassifiedCategories,
    canManageEventCategories,
    canManageCoupons,
    canManagePages,
    canManagePosts,
    canManageTerms,
    canManageNavigation,
  } = loaderData;

  // Kept A to Z by label, however many sections there are, so a new link
  // just needs adding anywhere in this list.
  const links: SidebarLink[] = [
    ...(canManageUsers ? [{ to: "/admin/users", label: "Users" }] : []),
    ...(canManageUsers ? [{ to: "/admin/comments", label: "Comments" }] : []),
    ...(canManageUsers
      ? [{ to: "/admin/message-reports", label: "Message Reports" }]
      : []),
    ...(canManageNavigation
      ? [{ to: "/admin/navigation", label: "Navigation" }]
      : []),
    ...(canManageUsers
      ? [{ to: "/admin/classified-reports", label: "Classified Reports" }]
      : []),
    ...(canManageAllSeries
      ? [
          { to: "/admin/series", label: "Event Series" },
          { to: "/admin/events", label: "Events" },
        ]
      : []),
    ...(canManageBanners ? [{ to: "/admin/banners", label: "Banners" }] : []),
    ...(canManageClassifiedCategories
      ? [
          {
            to: "/admin/classified-categories",
            label: "Classified Categories",
          },
        ]
      : []),
    ...(canManageEventCategories
      ? [{ to: "/admin/event-categories", label: "Event Categories" }]
      : []),
    ...(canManageCoupons ? [{ to: "/admin/coupons", label: "Coupons" }] : []),
    ...(canManagePages ? [{ to: "/admin/pages", label: "Pages" }] : []),
    ...(canManagePosts ? [{ to: "/admin/posts", label: "Posts" }] : []),
    ...(canManageTerms
      ? [{ to: "/admin/terms", label: "Tags and categories" }]
      : []),
  ].sort((a, b) => a.label.localeCompare(b.label));

  return <SidebarLayout title="Admin" links={links} />;
}
