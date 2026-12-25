import { formOptions } from "@tanstack/react-form";
import z from "zod";

/**
 * What the post form edits, as strings the browser can send. `termIds` is the
 * ids of the post's tags and categories joined by commas ("3,17"): a form
 * field with several values has no precedent here, and one string crosses the
 * wire the same way every other field does. `authorUserId` is null for no
 * author, and "" on the wire.
 */
export const postFormSchema = z.object({
  slug: z.string(),
  title: z.string(),
  body: z.string(),
  published: z.boolean(),
  /** "2013-08-25". Used when published; blank means today. */
  publishedOn: z.string(),
  authorUserId: z.string().nullable(),
  /** The byline. Blank uses the author's name. */
  authorName: z.string(),
  termIds: z.string(),
});

export const postFormOptions = formOptions({
  defaultValues: {
    slug: "",
    title: "",
    body: "",
    // A new post starts as a draft: nobody sees it until it is ready.
    published: false,
    publishedOn: "",
    authorUserId: null,
    authorName: "",
    termIds: "",
  } as z.infer<typeof postFormSchema>,
});

export const POST_FORM_BOOLEANS = ["published"];

export function parseTermIds(value: string): number[] {
  return [
    ...new Set(
      value
        .split(",")
        .map((part) => part.trim())
        .filter((part) => part !== "")
        .map(Number),
    ),
  ];
}

export function formatTermIds(ids: number[]): string {
  return ids.join(",");
}
