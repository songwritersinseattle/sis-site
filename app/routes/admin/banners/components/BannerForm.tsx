import { useFetcher } from "react-router";
import { mergeForm, useStore } from "@tanstack/react-form";
import { useTransform } from "@tanstack/react-form-remix";
import type z from "zod";
import { BannerBox } from "~/components/home/HomeBanners";
import { Box } from "~/components/ui/Box";
import { FormStateProp, useAppForm } from "~/lib/form-contexts";
import { bannerFormOptions, bannerFormSchema } from "../bannerForm";

type Props = {
  actionName: "createBanner" | "updateBanner";
  submitLabel: string;
  initialValues: z.infer<typeof bannerFormSchema>;
};

/**
 * Submits via its own fetcher so a server-side validation error (see
 * bannerValidation.server.ts) is read back from that fetcher's
 * `.data.formState`, the same way the coupon form does. Below the fields it
 * previews the banner as members will see it, from the unsaved form values.
 */
export function BannerForm({ actionName, submitLabel, initialValues }: Props) {
  const fetcher = useFetcher<{
    formState?: FormStateProp<typeof bannerFormOptions>;
    ok?: boolean;
  }>();
  const saving = fetcher.state !== "idle";
  const saved =
    actionName === "updateBanner" &&
    fetcher.state === "idle" &&
    fetcher.data?.ok === true;

  const isUpdate = actionName === "updateBanner";

  // No field-level `validators` here: bound fields don't render their own
  // errors, so a failing client check would just grey out Save with no
  // explanation. The server returns the same checks (body and sort order
  // required) as form-level errors, which are shown above the Save button.

  const form = useAppForm({
    ...bannerFormOptions,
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
        { ...bannerFormSchema.encode(value), _action: actionName },
        { method: "post" },
      ),
  });

  const formErrors = useStore(form.store, (s) => s.errors);
  const preview = useStore(form.store, (s) => ({
    title: s.values.title,
    body: s.values.body,
    variant: s.values.variant,
  }));

  return (
    <div className="space-y-8">
      <Box>
        <form.AppForm>
          <form.Form className="space-y-4" noValidate>
            <form.AppField
              name="title"
              children={(field) => (
                <field.TextField
                  label="Title"
                  helpText="Optional heading shown above the text."
                />
              )}
            />

            <form.AppField
              name="body"
              children={(field) => <field.MarkdownEditorField label="Body" />}
            />

            <div className="flex gap-3">
              <div className="flex-1">
                <form.AppField
                  name="variant"
                  children={(field) => (
                    <field.SelectField
                      label="Style"
                      options={[
                        { value: "info", label: "Info" },
                        { value: "warning", label: "Warning" },
                      ]}
                    />
                  )}
                />
              </div>
              <div className="flex-1">
                <form.AppField
                  name="audience"
                  children={(field) => (
                    <field.SelectField
                      label="Show to"
                      options={[
                        { value: "members", label: "Logged-in members" },
                        {
                          value: "everyone",
                          label: "Everyone, including logged-out visitors",
                        },
                      ]}
                    />
                  )}
                />
              </div>
            </div>

            <div className="flex gap-3">
              <div className="flex-1">
                <form.AppField
                  name="startsAt"
                  children={(field) => (
                    <field.TextField
                      label="Show from"
                      type="datetime-local"
                      helpText="Pacific time. Leave blank to show right away."
                    />
                  )}
                />
              </div>
              <div className="flex-1">
                <form.AppField
                  name="endsAt"
                  children={(field) => (
                    <field.TextField
                      label="Show until"
                      type="datetime-local"
                      helpText="Pacific time. Leave blank to show until turned off."
                    />
                  )}
                />
              </div>
            </div>

            <form.AppField
              name="sortOrder"
              children={(field) => (
                <field.TextField
                  label="Sort order"
                  type="number"
                  required={isUpdate}
                  helpText={
                    isUpdate
                      ? "Lower numbers show first."
                      : "Lower numbers show first. Leave blank to put it last."
                  }
                />
              )}
            />

            <form.AppField
              name="dismissible"
              children={(field) => (
                <field.CheckboxField label="Members can dismiss it" />
              )}
            />

            <form.AppField
              name="active"
              children={(field) => (
                <field.CheckboxField label="Active (uncheck to hide it without deleting it)" />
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

      <div>
        <h3 className="font-bold text-lg mb-4">Preview</h3>
        {preview.body.trim() ? (
          <BannerBox banner={preview} />
        ) : (
          <p className="text-sm text-gray-500">
            Start typing a body to see the preview.
          </p>
        )}
      </div>
    </div>
  );
}
