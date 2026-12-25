/** A category the events views can be narrowed to. */
export type CategoryOption = { slug: string; name: string };

/** The `?category=` the views share. An unknown slug is treated as no filter. */
export const CATEGORY_PARAM = "category";

export function categorySlugFromRequest(request: Request): string | null {
  return new URL(request.url).searchParams.get(CATEGORY_PARAM) || null;
}
