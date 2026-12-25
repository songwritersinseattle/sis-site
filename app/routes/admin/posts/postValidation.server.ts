import type z from "zod";
import { isValidContentSlug, slugFromTitle } from "~/lib/contentSlug";
import { parsePostDateInput, todayAsPostDate } from "~/lib/postDate";
import type { PostValues } from "~/lib/postAdmin.server";
import { parseTermIds, type postFormSchema } from "./postForm";

/**
 * Shared by the create (new.tsx) and edit (show.tsx) actions: checks the
 * field-level types in postFormSchema can't express, and turns the form's
 * strings into what the database stores.
 *
 * - `currentSlug` is the post's saved slug when editing and absent when
 *   creating: a blank slug is made from the title only on create, since on
 *   edit that would silently move the post.
 * - `authorAccountName` is the name of the member picked as author, which the
 *   action looks up (it is the byline when none is typed), or null for none.
 */
export function validatePostFormValues(
  value: z.infer<typeof postFormSchema>,
  {
    currentSlug,
    authorAccountName = null,
    now = new Date(),
  }: {
    currentSlug?: string;
    authorAccountName?: string | null;
    now?: Date;
  } = {},
): { data: PostValues } | { error: string } {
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
        "Slug can only have lowercase letters, numbers, hyphens and underscores, like our-first-post",
    };
  }

  let publishedAt: Date | null = null;
  if (value.published) {
    const typed = value.publishedOn.trim();
    publishedAt =
      typed === "" ? todayAsPostDate(now) : parsePostDateInput(typed);
    if (!publishedAt) {
      return { error: "Publish date must be a date, like 2026-03-01" };
    }
  }

  const termIds = parseTermIds(value.termIds);
  if (!termIds.every((id) => Number.isInteger(id) && id > 0)) {
    return { error: "A tag or category isn't valid. Reload and try again." };
  }

  return {
    data: {
      slug,
      title,
      body: value.body,
      publishedAt,
      authorUserId: value.authorUserId || null,
      authorName: value.authorName.trim() || authorAccountName || null,
      termIds,
    },
  };
}
