import { formOptions } from "@tanstack/react-form";
import { createInsertSchema } from "drizzle-zod";
import z from "zod";
import { pages } from "~/lib/db/schema";

/**
 * The slug is a plain string here and checked in pageValidation.server.ts:
 * blank means "use the title" on create, and whether it is reserved depends
 * on whether it is changing.
 */
export const pageFormSchema = createInsertSchema(pages, {
  slug: z.string(),
  title: z.string(),
  body: z.string(),
  published: z.boolean(),
  showTableOfContents: z.boolean(),
}).pick({
  slug: true,
  title: true,
  body: true,
  published: true,
  showTableOfContents: true,
});

export const pageFormOptions = formOptions({
  defaultValues: {
    slug: "",
    title: "",
    body: "",
    // A new page starts as a draft: nobody sees it until it is ready.
    published: false,
    showTableOfContents: false,
  } as z.infer<typeof pageFormSchema>,
});

export const PAGE_FORM_BOOLEANS = ["published", "showTableOfContents"];
