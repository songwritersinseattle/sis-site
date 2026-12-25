/**
 * A page's slug is its one-segment address (`/about`). Lowercase letters and
 * digits, joined by hyphens or underscores: what every imported page already
 * uses, and safe to put in a URL, a regular expression and a file name
 * without escaping. The leading digit and underscores are there for pages
 * like `2015_sis_awards_rules`.
 */
export const CONTENT_SLUG_PATTERN = /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/;

export function isValidContentSlug(slug: string): boolean {
  return CONTENT_SLUG_PATTERN.test(slug);
}

/**
 * A slug made from a title, for when the form's slug is left blank:
 * "Frequently Asked Questions!" becomes `frequently-asked-questions`. Empty
 * when the title has no letters or digits, which the caller reports as an
 * invalid slug.
 */
export function slugFromTitle(title: string): string {
  return title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
