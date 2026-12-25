import { formOptions } from "@tanstack/react-form";
import { createInsertSchema } from "drizzle-zod";
import type z from "zod";
import { classifiedCategories } from "~/lib/db/schema";

/** Order isn't a form field: admins drag categories to reorder them. */
export const classifiedCategoryFormSchema = createInsertSchema(
  classifiedCategories,
).pick({ name: true });

export const classifiedCategoryFormOptions = formOptions({
  defaultValues: {
    name: "",
  } as z.infer<typeof classifiedCategoryFormSchema>,
});

/**
 * What an action returns to show a form-level error. `errorMap.onServer` is
 * what keeps the message on screen (see the banner form for why).
 */
export function classifiedCategoryFormError(message: string) {
  return {
    formState: {
      errors: [message],
      errorMap: { onServer: message },
      values: {},
    },
  };
}

/** Trims the name and checks what the field-level types can't express. */
export function validateClassifiedCategoryFormValues(
  value: z.infer<typeof classifiedCategoryFormSchema>,
): { data: { name: string } } | { error: string } {
  const name = value.name.trim();
  if (!name) return { error: "Name is required" };
  return { data: { name } };
}
