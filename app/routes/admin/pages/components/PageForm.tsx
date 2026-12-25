import { useFetcher } from "react-router";
import { mergeForm, useStore } from "@tanstack/react-form";
import { useTransform } from "@tanstack/react-form-remix";
import type z from "zod";
import { SlugChangeWarning } from "~/components/admin/SlugChangeWarning";
import { Box } from "~/components/ui/Box";
import { FormStateProp, useAppForm } from "~/lib/form-contexts";
import type { ContentLinkers } from "~/lib/contentAdmin.server";
import { PAGE_IMAGE_BASE_URL } from "~/lib/imagePaths";
import { pageFormOptions, pageFormSchema } from "../pageForm";

type Props = {
  actionName: "createPage" | "updatePage";
  submitLabel: string;
  initialValues: z.infer<typeof pageFormSchema>;
  /** The mode the body opens in: see `markdownEditorMode`. */
  editorMode: "wysiwyg" | "source";
  /** The slug the page has now, when editing: changing it breaks links. */
  savedSlug?: string;
  /** What links to `savedSlug` today. */
  linkers?: ContentLinkers;
};

/**
 * Submits through its own fetcher, so a server-side error (see
 * pageValidation.server.ts) is read back from that fetcher's
 * `.data.formState`, the same way the banner form does.
 *
 * `editorMode` is the mode the body opens in. Rich text rewrites anything but
 * plain CommonMark, and imported pages hold raw HTML and tables, so the
 * caller passes "source" for a body that wouldn't survive it.
 */
export function PageForm({
  actionName,
  submitLabel,
  initialValues,
  editorMode,
  savedSlug,
  linkers,
}: Props) {
  const fetcher = useFetcher<{
    formState?: FormStateProp<typeof pageFormOptions>;
    ok?: boolean;
  }>();
  const saving = fetcher.state !== "idle";
  const saved =
    actionName === "updatePage" &&
    fetcher.state === "idle" &&
    fetcher.data?.ok === true;
  const isUpdate = actionName === "updatePage";

  const form = useAppForm({
    ...pageFormOptions,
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
        { ...pageFormSchema.encode(value), _action: actionName },
        { method: "post" },
      ),
  });

  const formErrors = useStore(form.store, (s) => s.errors);
  const slug = useStore(form.store, (s) => s.values.slug.trim());
  const slugChanging =
    savedSlug !== undefined && slug !== "" && slug !== savedSlug;

  // No field-level `validators`: bound fields don't render their own errors,
  // so a failing client check would just grey out Save with no explanation.
  // The server returns the same checks as form-level errors, shown above the
  // Save button.

  return (
    <Box>
      <form.AppForm>
        <form.Form className="space-y-4" noValidate>
          <form.AppField
            name="title"
            children={(field) => <field.TextField label="Title" required />}
          />

          <form.AppField
            name="slug"
            children={(field) => (
              <field.TextField
                label="Slug"
                required={isUpdate}
                helpText={
                  isUpdate
                    ? "The page's address, like about-us for /about-us."
                    : "The page's address, like about-us for /about-us. Leave blank to make it from the title."
                }
              />
            )}
          />

          {slugChanging && linkers && (
            <SlugChangeWarning
              from={`/${savedSlug}`}
              to={`/${slug}`}
              linkers={linkers}
              followsRecord="Menu entries follow the page, so they keep working."
            />
          )}

          <form.AppField
            name="body"
            children={(field) => (
              <field.MarkdownEditorField
                label="Body"
                defaultMode={editorMode}
                imageBaseUrl={PAGE_IMAGE_BASE_URL}
                imageUpload
              />
            )}
          />

          <form.AppField
            name="showTableOfContents"
            children={(field) => (
              <field.CheckboxField label="Show a table of contents above the page, from its headings" />
            )}
          />

          <form.AppField
            name="published"
            children={(field) => (
              <field.CheckboxField label="Published (uncheck to keep it as a draft that only editors can see)" />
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
