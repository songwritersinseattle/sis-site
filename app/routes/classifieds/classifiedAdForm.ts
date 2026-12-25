import { formOptions } from "@tanstack/react-form";
import { createInsertSchema } from "drizzle-zod";
import z from "zod";
import { classifiedAds } from "~/lib/db/schema";

export const CLASSIFIED_TITLE_MAX_LENGTH = 120;

/**
 * categoryId is a plain string ("" until the member picks one): a <select>
 * binds to a string value (BoundSelectInput has no numeric coercion), and a
 * number|null codec made encode() throw on submit. Parsed to an id server-side.
 */
export const classifiedAdFormSchema = createInsertSchema(classifiedAds, {
  title: z.string(),
  description: z.string(),
  categoryId: z.string(),
}).pick({ title: true, description: true, categoryId: true });

export const classifiedAdFormOptions = formOptions({
  defaultValues: {
    title: "",
    description: "",
    categoryId: "",
  } as z.infer<typeof classifiedAdFormSchema>,
});

/**
 * What an action returns to show a form-level error. `errorMap.onServer` is
 * what keeps the message on screen (see the banner form for why).
 */
export function classifiedAdFormError(message: string) {
  return {
    formState: {
      errors: [message],
      errorMap: { onServer: message },
      values: {},
    },
  };
}

/** Checks the field-level types can't express; trims the text fields. */
export function validateClassifiedAdFormValues(
  value: z.infer<typeof classifiedAdFormSchema>,
):
  | { data: { title: string; description: string; categoryId: number } }
  | { error: string } {
  const title = value.title.trim();
  const description = value.description.trim();
  if (!title) return { error: "Title is required" };
  if (title.length > CLASSIFIED_TITLE_MAX_LENGTH) {
    return {
      error: `Title must be ${CLASSIFIED_TITLE_MAX_LENGTH} characters or fewer`,
    };
  }
  if (!description) return { error: "Description is required" };
  const categoryId = Number(value.categoryId);
  if (value.categoryId === "" || !Number.isInteger(categoryId)) {
    return { error: "Choose a category" };
  }
  return { data: { title, description, categoryId } };
}
