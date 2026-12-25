import { FormErrors } from "~/components/forms/FormErrors";
import { useFormFetcher } from "~/lib/useFormFetcher";
import { useFetcher } from "react-router";
import { formOptions } from "@tanstack/react-form";
import type { InferSelectModel } from "drizzle-orm";
import z from "zod";
import type { registrationTierFields } from "~/lib/db/schema";
import { useAppForm } from "~/lib/form-contexts";
import { DeleteConfirmTable } from "~/routes/admin/event-categories/components/DeleteConfirmTable";

const ROLE_OPTIONS = [
  { value: "", label: "None" },
  { value: "name", label: "Name" },
  { value: "email", label: "Email" },
  { value: "url", label: "URL" },
] as const;

const roleLabel = (role: string | null): string =>
  ROLE_OPTIONS.find((o) => o.value === (role ?? ""))?.label ?? "None";

export const tierFieldSchema = z.object({
  label: z.string(),
  description: z.string(),
  fieldType: z.enum(["text", "textarea"]),
  role: z.enum(["", "name", "email", "url"]),
  required: z.enum(["true", "false"]),
});

export const tierFieldFormOptions = formOptions({
  defaultValues: {
    label: "",
    description: "",
    fieldType: "text" as "text" | "textarea",
    role: "" as "" | "name" | "email" | "url",
    required: "true" as "true" | "false",
  },
});

type TierField = InferSelectModel<typeof registrationTierFields>;

function AddTierFieldForm({
  addActionName,
  hiddenFields,
}: {
  addActionName: string;
  hiddenFields?: Record<string, string>;
}) {
  const { fetcher, errors } = useFormFetcher();

  const form = useAppForm({
    ...tierFieldFormOptions,
    onSubmit: ({ value }) =>
      fetcher.submit(
        {
          ...tierFieldSchema.encode(value),
          ...hiddenFields,
          _action: addActionName,
        },
        { method: "post" },
      ),
  });

  return (
    <form.AppForm>
      <form.Form className="space-y-3" noValidate>
        <div className="flex flex-wrap gap-3 items-end">
          <div className="flex-1 min-w-40">
            <form.AppField
              name="label"
              children={(field) => <field.TextField label="Label" required />}
            />
          </div>
          <div className="w-36">
            <form.AppField
              name="fieldType"
              children={(field) => (
                <field.SelectField
                  label="Type"
                  options={[
                    { value: "text", label: "Text" },
                    { value: "textarea", label: "Textarea" },
                  ]}
                />
              )}
            />
          </div>
          <div className="w-36">
            <form.AppField
              name="role"
              children={(field) => (
                <field.SelectField
                  label="Role"
                  options={ROLE_OPTIONS.map((o) => ({ ...o }))}
                />
              )}
            />
          </div>
          <div className="w-36">
            <form.AppField
              name="required"
              children={(field) => (
                <field.SelectField
                  label="Required"
                  options={[
                    { value: "true", label: "Required" },
                    { value: "false", label: "Optional" },
                  ]}
                />
              )}
            />
          </div>
        </div>
        <form.AppField
          name="description"
          children={(field) => (
            <field.TextField
              label="Description"
              helpText="Optional helper text shown to the applicant"
            />
          )}
        />
        <FormErrors errors={errors} />
        <form.SubmitButton>Add Field</form.SubmitButton>
      </form.Form>
    </form.AppForm>
  );
}

/**
 * A table of a tier's database-driven fields with delete buttons, plus an
 * "Add Field" form — the editing UI shared by the category-, series-, and
 * event-level field lists (#178), which differ only in which action name
 * each fetcher submits and what extra hidden identifiers (tierId, seriesId,
 * eventId) each add needs.
 */
export function TierFieldsList({
  fields,
  addActionName,
  deleteActionName,
  hiddenFields,
  emptyMessage = "No fields configured yet — the form will have nothing to ask.",
}: {
  fields: TierField[];
  addActionName: string;
  deleteActionName: string;
  hiddenFields?: Record<string, string>;
  emptyMessage?: string;
}) {
  const deleteFetcher = useFetcher();

  return (
    <div>
      <DeleteConfirmTable
        rows={fields}
        columns={[
          { header: "Label", render: (f) => f.label },
          {
            header: "Slug",
            render: (f) => f.slug,
            className: "py-2 pr-4 text-gray-500 text-sm font-mono",
          },
          {
            header: "Type",
            render: (f) => f.fieldType,
            className: "py-2 pr-4 text-gray-500 text-sm",
          },
          { header: "Role", render: (f) => roleLabel(f.role) },
          { header: "Required", render: (f) => (f.required ? "Yes" : "No") },
        ]}
        getId={(f) => f.id}
        getLabel={(f) => f.label}
        emptyMessage={emptyMessage}
        itemDescription="field"
        onDelete={(id) =>
          deleteFetcher.submit(
            { _action: deleteActionName, id: String(id) },
            { method: "post" },
          )
        }
      />
      <AddTierFieldForm
        addActionName={addActionName}
        hiddenFields={hiddenFields}
      />
    </div>
  );
}
