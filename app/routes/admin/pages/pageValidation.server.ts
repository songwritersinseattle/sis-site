import type z from "zod";
import type { PageValues } from "~/lib/pageAdmin.server";
import { isValidContentSlug, slugFromTitle } from "~/lib/contentSlug";
import { isReservedSlug } from "~/lib/reservedSlugs";
import type { pageFormSchema } from "./pageForm";

/**
 * Shared by the create (new.tsx) and edit (show.tsx) actions: checks the
 * field-level types in pageFormSchema can't express, and turns the form's
 * strings into what the database stores.
 *
 * `currentSlug` is the page's saved slug when editing, and absent when
 * creating. It matters twice: a blank slug is derived from the title only on
 * create (on edit it would silently move the page), and a reserved slug is
 * refused only when it is being chosen, so the one imported page that sits on
 * a reserved address (`events`) can still be edited without renaming it.
 */
export function validatePageFormValues(
  value: z.infer<typeof pageFormSchema>,
  currentSlug?: string,
): { data: PageValues } | { error: string } {
  const title = value.title.trim();
  if (!title) return { error: "Title is required" };

  let slug = value.slug.trim();
  if (!slug) {
    if (currentSlug !== undefined) return { error: "Slug is required" };
    slug = slugFromTitle(title);
  }
  if (!isValidContentSlug(slug)) {
    return {
      error:
        "Slug can only have lowercase letters, numbers, hyphens and underscores, like about-us",
    };
  }
  if (slug !== currentSlug && isReservedSlug(slug)) {
    return {
      error: `/${slug} is already used by the site, so a page there could never be reached. Choose another slug.`,
    };
  }

  return {
    data: {
      slug,
      title,
      body: value.body,
      published: value.published,
      showTableOfContents: value.showTableOfContents,
    },
  };
}
