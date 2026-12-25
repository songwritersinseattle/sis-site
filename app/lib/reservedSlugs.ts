import type { RouteConfigEntry } from "@react-router/dev/routes";
import routes from "../routes";

/**
 * Top-level names the app serves itself besides its routes: the folders and
 * files in `public/` (served by the CDN straight from the static build, ahead
 * of the server), the build's own `assets/` folder, and `.well-known`. A page
 * with one of these slugs would be shadowed by the file, never served.
 * test/lib/reservedSlugs.test.ts checks this list against `public/`.
 */
export const STATIC_TOP_LEVEL_NAMES = [
  "assets",
  ".well-known",
  "brand",
  "favicon.png",
  "fonts",
] as const;

/**
 * The first segment of every static route in `routes.ts`, lowercased
 * (`events/:eventId/manage` reserves `events`). A slug is one segment, matched
 * ahead of the `:id` catch-all that serves pages, so a page called `events`
 * would never be reached; and one called `tag` would sit beside `/tag/:tag`
 * for no good reason, so the whole segment is reserved, not only the paths
 * that would match a single segment exactly.
 */
function routeSegments(entries: RouteConfigEntry[]): string[] {
  return entries.flatMap((entry) => {
    const first = entry.path?.split("/")[0];
    if (first !== undefined && first !== "") {
      // `:id` and `*` match anything: they're the catch-alls, not names.
      return first.startsWith(":") || first === "*" ? [] : [first];
    }
    // A layout has no path of its own: its children are at the same level.
    return routeSegments(entry.children ?? []);
  });
}

const RESERVED = new Set(
  [...routeSegments(routes), ...STATIC_TOP_LEVEL_NAMES].map((name) =>
    name.toLowerCase(),
  ),
);

/**
 * Whether a page can't take this slug because the app already serves that
 * path. The admin's page form checks it before saving.
 */
export function isReservedSlug(slug: string): boolean {
  return RESERVED.has(slug.toLowerCase());
}

/** Every reserved name, sorted: for an error message and for tests. */
export function reservedSlugs(): string[] {
  return [...RESERVED].sort();
}
