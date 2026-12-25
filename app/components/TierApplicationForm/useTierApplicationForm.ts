import { mergeForm, useStore } from "@tanstack/react-form";
import { useTransform } from "@tanstack/react-form-remix";
import { useActionData, useSubmit } from "react-router";
import type z from "zod";
import { FormStateProp, useAppForm } from "~/lib/form-contexts";
import {
  tierApplicationFormOptions,
  tierApplicationFormSchema,
} from "~/lib/events/tierApplicationForm";

export type TierApplicationActionData =
  | {
      formState?: FormStateProp<typeof tierApplicationFormOptions>;
      /** Set when editing an existing request succeeded (no redirect follows). */
      ok?: boolean;
    }
  | null
  | undefined;

/**
 * Shared TanStack Form setup for the tier-application form. Used both by the
 * multi-series calendar flow (TierApplicationForm/index.tsx) and the
 * single-event apply form (EventApplyForm.tsx) — the only difference
 * between them is which default values get seeded (the calendar flow
 * starts blank; the single-event flow already knows the series and date,
 * so it seeds those directly).
 */
export function useTierApplicationForm(
  defaultValues: z.infer<
    typeof tierApplicationFormSchema
  > = tierApplicationFormOptions.defaultValues,
  extraSubmitFields: Record<string, string> = {},
) {
  const actionData = useActionData() as TierApplicationActionData;
  const submit = useSubmit();

  const form = useAppForm({
    ...tierApplicationFormOptions,
    defaultValues,
    transform: useTransform(
      (baseForm) => mergeForm(baseForm, actionData?.formState ?? {}),
      [actionData?.formState],
    ),
    onSubmit: ({ value }) =>
      submit(
        {
          ...tierApplicationFormSchema.encode(value),
          ...extraSubmitFields,
        },
        { method: "POST" },
      ),
  });

  const formErrors = useStore(form.store, (s) =>
    (s.errors as (string | undefined)[]).filter(
      (e): e is string => e !== undefined,
    ),
  );

  return { form, formErrors, actionData };
}
