export type FieldDefinition = {
  id: number;
  slug: string;
  label: string;
  description: string | null;
  fieldType: "text" | "textarea";
  /** Absent (categoryFields) is treated the same as false. */
  required?: boolean;
};

type FieldValues = Record<string, string | null> | null | undefined;

type FieldInputsProps = {
  fields: FieldDefinition[];
} & (
  | {
      /** Controlled: re-rendered on every keystroke, e.g. for a TanStack Form field. */
      value: FieldValues;
      onChange: (next: Record<string, string | null>) => void;
      defaultValues?: undefined;
    }
  | {
      /**
       * Uncontrolled: plain `name={field.slug}` inputs a native
       * `<form>` submission reads back with `formData.get(field.slug)` —
       * for a page with no client-side field state to hold, e.g. a
       * fetcher.Form post.
       */
      value?: undefined;
      onChange?: undefined;
      defaultValues?: FieldValues;
    }
);

/**
 * Inputs for an admin-defined list of fields, keyed by field slug — shared
 * by a category's custom event fields (categoryFields) and a registration
 * tier's application fields (registrationTierFields), which have the same
 * shape. An empty controlled input stores null rather than "" so unset
 * fields stay absent.
 */
export function FieldInputs({
  fields,
  value,
  defaultValues,
  onChange,
}: FieldInputsProps) {
  return (
    <div className="space-y-4">
      {fields.map((field) => {
        const fieldValue = value?.[field.slug];
        const onFieldChange = (raw: string) =>
          onChange?.({
            ...value,
            [field.slug]: raw === "" ? null : raw,
          });
        const sharedProps = onChange
          ? {
              value: fieldValue ?? "",
              onChange: (
                e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
              ) => onFieldChange(e.target.value),
            }
          : {
              name: field.slug,
              defaultValue: defaultValues?.[field.slug] ?? "",
            };

        return (
          <div key={field.id}>
            <label className="block font-bold mb-1">
              {field.label}
              {field.required && " *"}
            </label>
            {field.description && (
              <p className="text-sm text-gray-500 mb-1">{field.description}</p>
            )}
            {field.fieldType === "textarea" ? (
              <textarea
                {...sharedProps}
                required={field.required}
                className="w-full border-2 border-black p-2 text-sm"
                rows={3}
              />
            ) : (
              <input
                type="text"
                {...sharedProps}
                required={field.required}
                className="w-full border-2 border-black p-2 text-sm"
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
