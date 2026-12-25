import { useFetcher } from "react-router";
import { mergeForm, useStore } from "@tanstack/react-form";
import { useTransform } from "@tanstack/react-form-remix";
import type z from "zod";
import { Box } from "~/components/ui/Box";
import { FormStateProp, useAppForm } from "~/lib/form-contexts";
import {
  classifiedCategoryFormOptions,
  classifiedCategoryFormSchema,
} from "../classifiedCategoryForm";

type Props = {
  actionName: "createCategory" | "updateCategory";
  submitLabel: string;
  initialValues: z.infer<typeof classifiedCategoryFormSchema>;
};

/**
 * Submits via its own fetcher so a server-side error (a blank or duplicate
 * name) is read back from that fetcher's `.data.formState`. No field-level
 * `validators`: bound fields don't render their own errors, so a failing
 * client check would only grey out Save with no explanation.
 */
export function ClassifiedCategoryForm({
  actionName,
  submitLabel,
  initialValues,
}: Props) {
  const fetcher = useFetcher<{
    formState?: FormStateProp<typeof classifiedCategoryFormOptions>;
    ok?: boolean;
  }>();
  const saving = fetcher.state !== "idle";
  const isUpdate = actionName === "updateCategory";
  const saved = isUpdate && fetcher.state === "idle" && fetcher.data?.ok;

  const form = useAppForm({
    ...classifiedCategoryFormOptions,
    transform: useTransform(
      (baseForm) =>
        mergeForm(
          baseForm,
          fetcher.data?.formState ?? { values: initialValues },
        ),
      [fetcher.data, initialValues],
    ),
    onSubmit: ({ value }) =>
      fetcher.submit(
        { ...classifiedCategoryFormSchema.encode(value), _action: actionName },
        { method: "post" },
      ),
  });

  const formErrors = useStore(form.store, (s) => s.errors);

  return (
    <Box>
      <form.AppForm>
        <form.Form className="space-y-4" noValidate>
          <form.AppField
            name="name"
            children={(field) => <field.TextField label="Name" />}
          />

          {formErrors.map((err, i) => (
            <p key={i} className="text-red-600 text-sm">
              {String(err)}
            </p>
          ))}

          <div className="flex items-center gap-3">
            <form.SubmitButton disabled={saving} submittingContent="Saving…">
              {submitLabel}
            </form.SubmitButton>
            {saved && <span className="text-green-700 text-sm">Saved!</span>}
          </div>
        </form.Form>
      </form.AppForm>
    </Box>
  );
}
