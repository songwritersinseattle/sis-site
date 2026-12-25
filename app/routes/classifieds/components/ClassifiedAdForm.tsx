import { useFetcher } from "react-router";
import { mergeForm, useStore } from "@tanstack/react-form";
import { useTransform } from "@tanstack/react-form-remix";
import type z from "zod";
import { Box } from "~/components/ui/Box";
import { FormStateProp, useAppForm } from "~/lib/form-contexts";
import {
  CLASSIFIED_TITLE_MAX_LENGTH,
  classifiedAdFormOptions,
  classifiedAdFormSchema,
} from "../classifiedAdForm";

type Props = {
  actionName: "createAd" | "updateAd";
  submitLabel: string;
  categories: { id: number; name: string }[];
  initialValues: z.infer<typeof classifiedAdFormSchema>;
};

/**
 * Submits via its own fetcher so a server-side error is read back from that
 * fetcher's `.data.formState`. No field-level `validators`: bound fields
 * don't render their own errors, so a failing client check would only grey
 * out the button with no explanation — the server returns the same checks
 * as form-level errors, shown above the button.
 */
export function ClassifiedAdForm({
  actionName,
  submitLabel,
  categories,
  initialValues,
}: Props) {
  const fetcher = useFetcher<{
    formState?: FormStateProp<typeof classifiedAdFormOptions>;
    ok?: boolean;
  }>();
  const saving = fetcher.state !== "idle";
  const saved =
    actionName === "updateAd" &&
    fetcher.state === "idle" &&
    fetcher.data?.ok === true;

  const form = useAppForm({
    ...classifiedAdFormOptions,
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
        { ...classifiedAdFormSchema.encode(value), _action: actionName },
        { method: "post" },
      ),
  });

  const formErrors = useStore(form.store, (s) => s.errors);

  return (
    <Box>
      <form.AppForm>
        <form.Form className="space-y-4" noValidate>
          <form.AppField
            name="title"
            children={(field) => (
              <field.TextField
                label="Title"
                required
                maxLength={CLASSIFIED_TITLE_MAX_LENGTH}
              />
            )}
          />

          <form.AppField
            name="categoryId"
            children={(field) => (
              <field.SelectField
                label="Category"
                options={[
                  { value: "", label: "Choose a category…" },
                  ...categories.map((c) => ({
                    value: String(c.id),
                    label: c.name,
                  })),
                ]}
              />
            )}
          />

          <form.AppField
            name="description"
            children={(field) => (
              <field.MarkdownEditorField label="Description" />
            )}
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
