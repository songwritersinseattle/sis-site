/**
 * Turns a display name into a URL/identifier-safe slug: lowercase, trimmed,
 * non-alphanumeric characters (other than spaces and hyphens) stripped, and
 * whitespace/hyphen runs collapsed to a single hyphen.
 *
 * Example: "  Couth Buzzard!  " -> "couth-buzzard"
 */
export function slugify(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-");
}
