import type z from "zod";
import { isValidContentSlug, slugFromTitle } from "~/lib/contentSlug";
import type { TermValues } from "~/lib/termAdmin.server";
import type { termFormSchema } from "./termForm";

/**
 * Shared by the create (new.tsx) and edit (show.tsx) actions. A blank slug is
 * made from the name when creating (`editing` false); on edit it is an error,
 * since a blank one would move the term's archive without anyone choosing it.
 */
export function validateTermFormValues(
  value: z.infer<typeof termFormSchema>,
  { editing }: { editing: boolean },
): { data: TermValues } | { error: string } {
  const name = value.name.trim();
  if (!name) return { error: "Name is required" };

  let slug = value.slug.trim();
  if (!slug) {
    if (editing) return { error: "Slug is required" };
    slug = slugFromTitle(name);
  }
  if (!isValidContentSlug(slug)) {
    return {
      error:
        "Slug can only have lowercase letters, numbers, hyphens and underscores, like open-mic",
    };
  }
  return { data: { name, slug } };
}
