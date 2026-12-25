import { FormErrors } from "~/components/forms/FormErrors";
import { useFormFetcher } from "~/lib/useFormFetcher";
import { useFetcher } from "react-router";
import { formOptions } from "@tanstack/react-form";
import type { InferSelectModel } from "drizzle-orm";
import z from "zod";
import { Box } from "~/components/ui/Box";
import type { categoryFields } from "~/lib/db/schema";
import { useAppForm } from "~/lib/form-contexts";
import { DeleteConfirmTable } from "./DeleteConfirmTable";

export const addFieldSchema = z.object({
  label: z.string(),
  description: z.string(),
  fieldType: z.enum(["text", "textarea"]),
});

export const addFieldFormOptions = formOptions({
  defaultValues: {
    label: "",
    description: "",
    fieldType: "text" as "text" | "textarea",
  },
});

type CategoryField = InferSelectModel<typeof categoryFields>;

function AddFieldForm() {
  const { fetcher, errors } = useFormFetcher();

  const form = useAppForm({
    ...addFieldFormOptions,
    onSubmit: ({ value }) =>
      fetcher.submit(
        {
          label: value.label,
          description: value.description,
          fieldType: value.fieldType,
          _action: "addField",
        },
        { method: "post" },
      ),
  });

  return (
    <form.AppForm>
      <form.Form className="space-y-3" noValidate>
        <div className="flex gap-3 items-end">
          <div className="flex-1">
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
        </div>
        <form.AppField
          name="description"
          children={(field) => (
            <field.TextField
              label="Description"
              helpText="Optional helper text shown to registrants"
            />
          )}
        />
        <FormErrors errors={errors} />
        <form.SubmitButton>Add Field</form.SubmitButton>
      </form.Form>
    </form.AppForm>
  );
}

export function FieldsPanel({ fields }: { fields: CategoryField[] }) {
  const deleteFetcher = useFetcher();

  return (
    <Box>
      <h3 className="font-bold text-lg mb-4">Custom Fields</h3>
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
        ]}
        getId={(f) => f.id}
        getLabel={(f) => f.label}
        emptyMessage="No custom fields yet."
        itemDescription="field"
        onDelete={(id) =>
          deleteFetcher.submit(
            { _action: "deleteField", id: String(id) },
            { method: "post" },
          )
        }
      />
      <h4 className="font-semibold mb-3">Add Field</h4>
      <AddFieldForm />
    </Box>
  );
}
