import { useStore } from "@tanstack/react-form";
import type z from "zod";
import { SlugChangeWarning } from "~/components/admin/SlugChangeWarning";
import { FormErrors } from "~/components/forms/FormErrors";
import { Box } from "~/components/ui/Box";
import type { ContentLinkers } from "~/lib/contentAdmin.server";
import { useAppForm } from "~/lib/form-contexts";
import { useFormFetcher } from "~/lib/useFormFetcher";
import { termFormOptions, termFormSchema } from "../termForm";

type Props = {
  actionName: "createTerm" | "updateTerm";
  submitLabel: string;
  initialValues: z.infer<typeof termFormSchema>;
  /** The slug the term has now, when editing: changing it breaks links. */
  savedSlug?: string;
  /** What links to the term's archive today. */
  linkers?: ContentLinkers;
};

const KIND_LABELS = { tag: "Tag", category: "Category" } as const;

export function TermForm({
  actionName,
  submitLabel,
  initialValues,
  savedSlug,
  linkers,
}: Props) {
  const { fetcher, errors, saved } = useFormFetcher();
  const isUpdate = actionName === "updateTerm";

  const form = useAppForm({
    ...termFormOptions,
    defaultValues: initialValues,
    onSubmit: ({ value }) =>
      fetcher.submit(
        { ...termFormSchema.encode(value), _action: actionName },
        { method: "post" },
      ),
  });

  const kind = useStore(form.store, (s) => s.values.kind);
  const slug = useStore(form.store, (s) => s.values.slug.trim());
  const slugChanged = isUpdate && savedSlug !== undefined && slug !== savedSlug;

  return (
    <Box>
      <form.AppForm>
        <form.Form className="space-y-4" noValidate>
          {isUpdate ? (
            <p className="text-sm text-gray-600">
              {KIND_LABELS[kind]} · shown at /{kind}/{savedSlug}
            </p>
          ) : (
            <form.AppField
              name="kind"
              children={(field) => (
                <field.SelectField
                  label="Kind"
                  helpText="Posts have any number of tags, and categories are the broad sections."
                  options={[
                    { value: "tag", label: "Tag" },
                    { value: "category", label: "Category" },
                  ]}
                />
              )}
            />
          )}
          <form.AppField
            name="name"
            children={(field) => <field.TextField label="Name" required />}
          />
          <form.AppField
            name="slug"
            children={(field) => (
              <field.TextField
                label="Slug"
                helpText={
                  isUpdate
                    ? undefined
                    : "The address, like open-mic for /tag/open-mic. Leave blank to make it from the name."
                }
              />
            )}
          />
          {slugChanged && linkers && (
            <SlugChangeWarning
              from={`/${kind}/${savedSlug}`}
              to={`/${kind}/${slug || "…"}`}
              linkers={linkers}
            />
          )}
          <FormErrors errors={errors} />
          {saved && isUpdate && (
            <span className="text-green-700 text-sm">Saved!</span>
          )}
          <form.SubmitButton>{submitLabel}</form.SubmitButton>
        </form.Form>
      </form.AppForm>
    </Box>
  );
}
