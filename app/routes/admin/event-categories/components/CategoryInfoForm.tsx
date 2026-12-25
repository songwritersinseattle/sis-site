import { FormErrors } from "~/components/forms/FormErrors";
import { useFormFetcher } from "~/lib/useFormFetcher";
import { formOptions } from "@tanstack/react-form";
import z from "zod";
import { Box } from "~/components/ui/Box";
import { useAppForm } from "~/lib/form-contexts";

export const categoryInfoSchema = z.object({
  name: z.string(),
  description: z.string().nullable(),
  color: z.string().nullable(),
  hostReviewDefault: z.enum(["allowed", "restricted"]),
});

export const categoryInfoFormOptions = formOptions({
  defaultValues: {
    name: "",
    description: null as string | null,
    color: null as string | null,
    hostReviewDefault: "allowed" as "allowed" | "restricted",
  },
});

type Category = {
  name: string;
  description: string | null;
  color: string | null;
  hostReviewDefault: "allowed" | "restricted";
};

export function CategoryInfoForm({ category }: { category: Category }) {
  const { fetcher, errors } = useFormFetcher();

  const form = useAppForm({
    ...categoryInfoFormOptions,
    defaultValues: {
      name: category.name,
      description: category.description,
      color: category.color,
      hostReviewDefault: category.hostReviewDefault,
    },
    onSubmit: ({ value }) =>
      fetcher.submit(
        {
          name: value.name,
          description: value.description ?? "",
          color: value.color ?? "",
          hostReviewDefault: value.hostReviewDefault,
          _action: "updateCategory",
        },
        { method: "post" },
      ),
  });

  return (
    <Box>
      <h3 className="font-bold text-lg mb-4">Category Info</h3>
      <form.AppForm>
        <form.Form className="space-y-4" noValidate>
          <form.AppField
            name="name"
            children={(field) => <field.TextField label="Name" required />}
          />
          <form.AppField
            name="description"
            children={(field) => (
              <field.TextAreaField label="Description" rows={3} />
            )}
          />
          <form.AppField
            name="color"
            children={(field) => (
              <field.ColorPickerField
                label="Color"
                helpText="Pick a color, or type any CSS color such as #ff0000"
              />
            )}
          />
          <form.AppField
            name="hostReviewDefault"
            children={(field) => (
              <field.SelectField
                label="Application review"
                helpText="Whether an event/series host can approve or reject this category's applications by default, or whether that requires the separate review-applications permission."
                options={[
                  { value: "allowed", label: "Hosts can review" },
                  {
                    value: "restricted",
                    label: "Requires review permission",
                  },
                ]}
              />
            )}
          />
          <FormErrors errors={errors} />
          <form.SubmitButton>Save</form.SubmitButton>
        </form.Form>
      </form.AppForm>
    </Box>
  );
}
