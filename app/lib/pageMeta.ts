import type { MetaDescriptor } from "react-router";

// Not env-driven — a real staging-aware version would need an env var
// (see emails.server.tsx's siteUrl() for the same caveat), which is a
// separate, larger change than this dedup. Hardcoded to production, same
// as every call site this replaces already was.
const SITE_ORIGIN = "https://www.songwritersinseattle.com";

export function siteUrl(path: string): string {
  return `${SITE_ORIGIN}${path}`;
}

const SITE_NAME = "Songwriters in Seattle";

/**
 * The title/og:title/og:url/canonical shape most routes' `meta()` repeats
 * verbatim — reduces each to a one-line call. `title` is optional: omit it
 * (or pass null/undefined, e.g. home.tsx during an error-boundary render
 * with no loaderData) for the bare site name with no " – Songwriters in
 * Seattle" suffix. Extra descriptors — a description, og:type, author tags,
 * whatever a given page wants beyond the base four — pass as trailing
 * arguments and are appended as-is (posts/detail.tsx).
 */
export function pageMeta(
  { title, path }: { title?: string | null; path: string },
  ...extra: MetaDescriptor[]
): MetaDescriptor[] {
  const url = siteUrl(path);
  return [
    { title: title ? `${title} – ${SITE_NAME}` : SITE_NAME },
    { property: "og:title", content: title ?? SITE_NAME },
    { property: "og:url", content: url },
    { name: "canonical", tagName: "link", rel: "canonical", href: url },
    ...extra,
  ];
}
