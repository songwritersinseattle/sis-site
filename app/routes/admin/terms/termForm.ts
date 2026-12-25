import { formOptions } from "@tanstack/react-form";
import z from "zod";

/**
 * What the term form edits. `kind` is chosen when a term is made and only
 * shown afterwards. A blank slug is made from the name when creating.
 */
export const termFormSchema = z.object({
  kind: z.enum(["tag", "category"]),
  name: z.string(),
  slug: z.string(),
});

export const termFormOptions = formOptions({
  defaultValues: {
    kind: "tag",
    name: "",
    slug: "",
  } as z.infer<typeof termFormSchema>,
});
