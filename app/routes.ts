import {
  type RouteConfig,
  index,
  layout,
  prefix,
  route,
} from "@react-router/dev/routes";
import { MOVED_ADMIN_SECTIONS } from "./routes/admin/moved-sections";

export default [
  layout("routes/default-layout.tsx", [
    index("routes/home.tsx"),
    route("login", "routes/login.tsx"),
    route("logout", "routes/logout.tsx"),
    route("signup", "routes/signup.tsx"),
    route("signup/passkey", "routes/signup-passkey.tsx"),
    route("forgot-password", "routes/forgot-password.tsx"),
    route("reset-password", "routes/reset-password.tsx"),
    route("account-setup", "routes/account-setup/index.tsx"),
    route("my-account", "routes/my-account-layout.tsx", [
      index("routes/my-account/profile.tsx"),
      route("security", "routes/my-account/security.tsx"),
      route("announcements", "routes/my-account/announcements.tsx"),
      route("payments", "routes/my-account/payments.tsx"),
      route("payments/:paymentId/receipt", "routes/my-account/receipt.ts"),
    ]),
    route("my-events", "routes/my-events/redirect.ts", {
      id: "my-events-upcoming",
    }),
    route("my-events/past", "routes/my-events/redirect.ts", {
      id: "my-events-past",
    }),
    route("my-events/calendar", "routes/my-events/redirect.ts", {
      id: "my-events-calendar",
    }),
    route("my-events/:token/calendar.ics", "routes/my-events/calendar-feed.ts"),
    route("messages", "routes/messages/index.tsx"),
    route("messages/new/:userId", "routes/messages/new.tsx"),
    route("messages/:conversationId", "routes/messages/detail.tsx"),
    route("posts", "routes/posts/index.tsx"),
    route("posts/page/:page", "routes/posts/list.tsx"),
    // Where files used to be in public/
    ...[
      "audio/*",
      "images/*",
      "post-content/images/*",
      "posts/images/*",
      "sis-brochure-2026.pdf",
      "wp-content/*",
    ].map((path) =>
      route(path, "routes/legacy-media-redirect.ts", {
        id: `legacy-media:${path}`,
      }),
    ),
    route("posts/:id", "routes/posts/detail.tsx"),
    route("video", "routes/video.tsx"),
    route("showcases", "routes/showcases.tsx"),
    route("donations", "routes/donations.tsx"),
    // /events/:eventId (routes/events/detail.tsx) now serves any event,
    // rendering an "Apply to Perform" flow for approval-gated tiers and a
    // plain RSVP flow for public ones (see #47).
    layout("routes/events/browse-layout.tsx", [
      route("events", "routes/events/month-calendar.tsx"),
      route("events/upcoming", "routes/events/upcoming.tsx"),
      route("events/past", "routes/events/past.tsx"),
    ]),
    // The calendar's address before it became the Events landing view.
    route("events/calendar", "routes/events/calendar-redirect.ts"),
    route("events/:eventId", "routes/events/detail.tsx"),
    route("events/:eventId/calendar.ics", "routes/events/calendar.ts"),
    route("series", "routes/series/index.tsx"),
    route("series/:slug", "routes/series/detail.tsx", [
      index("routes/series/upcoming.tsx"),
      route("past", "routes/series/past.tsx"),
    ]),
    route("classifieds", "routes/classifieds/index.tsx"),
    route("classifieds/new", "routes/classifieds/new.tsx"),
    route("classifieds/:adId", "routes/classifieds/detail.tsx"),
    route("classifieds/:adId/edit", "routes/classifieds/edit.tsx"),
    route("members", "routes/members/index.tsx"),
    route("members/:userId", "routes/members/detail.tsx"),
    route("tag/:tag", "routes/tag.tsx"),
    route("category/:category", "routes/category.tsx"),
    route("author/:author", "routes/author.tsx"),
    // Recover old WordPress permalinks (/page/N, /YYYY/MM/slug) instead of 404ing them.
    route("page/:page", "routes/legacy-page-redirect.tsx"),
    route(":year/:month/:slug", "routes/legacy-post-redirect.tsx"),
    route(":id", "routes/page.tsx"),
    // Catches multi-segment paths (e.g. from vulnerability scanners) that
    // don't match any route above, including the single-segment `:id`.
    route("*", "routes/not-found.tsx"),
  ]),
  // Tab-per-concern split (#296) — one shared layout (auth and manage-event
  // ability check + tab nav) with a focused route per tab, rather than one page
  // with every section on it.
  route("events/:eventId/manage", "routes/events/manage-layout.tsx", [
    index("routes/events/manage/edit.tsx"),
    route("registration", "routes/events/manage/registration.tsx"),
    route("attendees", "routes/events/manage/attendees.tsx"),
    route("check-in", "routes/events/manage/check-in.tsx"),
    route("publish", "routes/events/manage/publish.tsx"),
    route("access", "routes/events/manage/access.tsx"),
  ]),
  route("api/auth/*", "routes/api/auth.ts"),
  route("api/banners/:bannerId/dismiss", "routes/api/banner-dismiss.ts"),
  route("api/calendar-feed-token", "routes/api/calendar-feed-token.ts"),
  route("api/card-setup-coupon", "routes/api/card-setup-coupon.ts"),
  route("api/checkout-coupon", "routes/api/checkout-coupon.ts"),
  route("api/content-images", "routes/api/content-images.ts"),
  route("api/current-user", "routes/api/current-user.ts"),
  route("api/login-provider-hint", "routes/api/login-provider-hint.ts"),
  route(
    "api/registration-request-reassignment-targets",
    "routes/api/registration-request-reassignment-targets.ts",
  ),
  route("api/direct-uploads", "routes/api/direct-uploads.ts"),
  route("api/content-files", "routes/api/content-files.ts"),
  route("api/stripe-webhook", "routes/api/stripe-webhook.ts"),
  route(
    "api/unread-conversation-count",
    "routes/api/unread-conversation-count.ts",
  ),
  route("api/user-search", "routes/api/user-search.ts"),
  // 301 redirects from the old /admin/showcases/* URLs (renamed to
  // /admin/series/* once the series-admin UI was generalized beyond the
  // Showcase category) so bookmarked admin links keep working.
  route("admin/showcases", "routes/admin/showcases-redirects/index.tsx"),
  route(
    "admin/showcases/:seriesId",
    "routes/admin/showcases-redirects/show.tsx",
  ),
  route(
    "admin/showcases/:seriesId/edit",
    "routes/admin/showcases-redirects/edit.tsx",
  ),
  route(
    "admin/showcases/:seriesId/events/:eventId",
    "routes/admin/showcases-redirects/events-show.tsx",
  ),
  route(
    "admin/showcases/:seriesId/events/:eventId/edit",
    "routes/admin/showcases-redirects/events-edit.tsx",
  ),
  // Kept at the /admin/events/series/:seriesId/edit URL, but deliberately NOT nested
  // under the "admin" layout below — that layout's middleware requires a
  // site-wide admin role, which would lock out series hosts. This route does
  // its own manage-series ability check (admin OR series host) instead, the same
  // pattern as /events/:eventId/manage.
  route("admin/events/series/:seriesId/edit", "routes/admin/series/edit.tsx"),
  // Same reasoning as edit.tsx above (#290) — the series overview (upcoming
  // events, cross-event requests, tier fields) is host-relevant, not just
  // admin-relevant, so it does its own manage-series ability check instead of
  // relying on admin/series-layout.tsx's blanket site-admin gate.
  route("admin/events/series/:seriesId", "routes/admin/series/show.tsx"),
  // These two single-event pages used to duplicate events/manage.tsx's
  // functionality behind the strict admin-only gate below (#290) — they're
  // now just redirects to the one real implementation, so they don't need
  // their own permission check (manage.tsx does its own manage-event
  // ability check) or a place inside that gated layout.
  route(
    "admin/events/series/:seriesId/events/:eventId",
    "routes/admin/series/events/show.tsx",
  ),
  route(
    "admin/events/series/:seriesId/events/:eventId/edit",
    "routes/admin/series/events/edit.tsx",
  ),
  // Where admin sections were before they were grouped.
  ...Object.keys(MOVED_ADMIN_SECTIONS).map((section) =>
    route(`admin/${section}/*`, "routes/admin/moved-redirect.ts", {
      id: `moved-admin:${section}`,
    }),
  ),
  route("admin", "routes/admin.tsx", [
    index("routes/admin/index.tsx"),
    route(
      "classifieds",
      "routes/admin/group-layout.tsx",
      { id: "admin-classifieds" },
      [
        index("routes/admin/group-index.ts", { id: "admin-classifieds-index" }),
        layout("routes/admin/classified-categories-layout.tsx", [
          ...prefix("categories", [
            index("routes/admin/classified-categories/index.tsx"),
            route(":categoryId", "routes/admin/classified-categories/show.tsx"),
          ]),
        ]),
        layout(
          "routes/admin/users-layout.tsx",
          { id: "admin-classified-reports-gate" },
          [route("reports", "routes/admin/classified-reports.tsx")],
        ),
      ],
    ),
    route("cms", "routes/admin/group-layout.tsx", { id: "admin-cms" }, [
      index("routes/admin/group-index.ts", { id: "admin-cms-index" }),
      layout("routes/admin/pages-layout.tsx", [
        ...prefix("pages", [
          index("routes/admin/pages/index.tsx"),
          // Before ":pageId", which would take "new" as an id.
          route("new", "routes/admin/pages/new.tsx"),
          route(":pageId", "routes/admin/pages/show.tsx"),
          route(":pageId/history", "routes/admin/pages/history.tsx"),
          route(
            ":pageId/history/:revisionId",
            "routes/admin/pages/revision.tsx",
          ),
        ]),
      ]),
      layout("routes/admin/posts-layout.tsx", [
        ...prefix("posts", [
          index("routes/admin/posts/index.tsx"),
          // Before ":postId", which would take "new" as an id.
          route("new", "routes/admin/posts/new.tsx"),
          route(":postId", "routes/admin/posts/show.tsx"),
          route(":postId/history", "routes/admin/posts/history.tsx"),
          route(
            ":postId/history/:revisionId",
            "routes/admin/posts/revision.tsx",
          ),
        ]),
      ]),
      layout("routes/admin/navigation-layout.tsx", [
        ...prefix("navigation", [
          index("routes/admin/navigation/index.tsx"),
          // Before ":itemId", which would take "new" as an id.
          route("new", "routes/admin/navigation/new.tsx"),
          route(":itemId", "routes/admin/navigation/show.tsx"),
        ]),
      ]),
      layout("routes/admin/terms-layout.tsx", [
        ...prefix("terms", [
          index("routes/admin/terms/index.tsx"),
          // Before ":termId", which would take "new" as an id.
          route("new", "routes/admin/terms/new.tsx"),
          route(":termId", "routes/admin/terms/show.tsx"),
        ]),
      ]),
      layout("routes/admin/banners-layout.tsx", [
        ...prefix("banners", [
          index("routes/admin/banners/index.tsx"),
          route(":bannerId", "routes/admin/banners/show.tsx"),
        ]),
      ]),
    ]),
    route("events", "routes/admin/group-layout.tsx", { id: "admin-events" }, [
      // Standalone (series-less) events — series-backed events are managed
      // from their series, under the "series" prefix below.
      layout("routes/admin/events-layout.tsx", [
        index("routes/admin/events/index.tsx"),
      ]),
      layout("routes/admin/series-layout.tsx", [
        ...prefix("series", [index("routes/admin/series/index.tsx")]),
      ]),
      layout("routes/admin/event-categories-layout.tsx", [
        ...prefix("categories", [
          index("routes/admin/event-categories/index.tsx"),
          route(
            ":categoryId/tiers/:tierId",
            "routes/admin/event-categories/tier.tsx",
          ),
          route(":categoryId", "routes/admin/event-categories/show.tsx"),
        ]),
      ]),
      layout("routes/admin/coupons-layout.tsx", [
        ...prefix("coupons", [
          index("routes/admin/coupons/index.tsx"),
          route(":couponId", "routes/admin/coupons/show.tsx"),
        ]),
      ]),
      layout("routes/admin/users-layout.tsx", { id: "admin-comments-gate" }, [
        route("comments", "routes/admin/comments.tsx"),
      ]),
    ]),
    route("users", "routes/admin/group-layout.tsx", { id: "admin-users" }, [
      layout("routes/admin/users-layout.tsx", [
        index("routes/admin/users.tsx"),
        route("message-reports", "routes/admin/message-reports.tsx"),
        route(":userId", "routes/admin/user-detail.tsx"),
      ]),
    ]),
  ]),
] satisfies RouteConfig;
