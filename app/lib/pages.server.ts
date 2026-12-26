import type { ReadDb } from "~/lib/db-context";
import { PAGE_IMAGE_BASE_URL } from "~/lib/imagePaths";
import { renderTrustedMarkdown, type Heading } from "~/lib/trustedMarkdown";
import { findPublishedPageBySlug } from "~/lib/repositories/pages.server";

export type PublishedPage = {
  slug: string;
  title: string;
  /** Sanitized HTML, safe to inject as-is. */
  html: string;
  /** h2–h6, each with the `id` rendered on it, for a table of contents. */
  headings: Heading[];
  showTableOfContents: boolean;
};

/**
 * A page rendered from its markdown, exactly as the public sees it. The
 * public routes call it through getPublishedPage; the admin calls it
 * directly to preview a draft, so a preview can't differ from the page.
 */
export function renderPage(page: {
  slug: string;
  title: string;
  body: string;
  showTableOfContents: boolean;
}): PublishedPage {
  // Images are relative to the site root, like the files they were written for.
  const { html, headings } = renderTrustedMarkdown(page.body, {
    imageBaseUrl: PAGE_IMAGE_BASE_URL,
  });
  return {
    slug: page.slug,
    title: page.title,
    html,
    headings,
    showTableOfContents: page.showTableOfContents,
  };
}

/**
 * A page as the public sees it, rendered from its markdown. An unpublished
 * page is a draft, so it comes back as undefined here like a page that
 * doesn't exist: the public routes serve the same response to everyone (and
 * cache it), so they can't show a draft to the editors who may see one. The
 * admin screens preview drafts.
 */
export async function getPublishedPage(
  db: ReadDb,
  slug: string,
): Promise<(PublishedPage & { id: number }) | undefined> {
  const page = await findPublishedPageBySlug(db, slug);
  return page && { id: page.id, ...renderPage(page) };
}
