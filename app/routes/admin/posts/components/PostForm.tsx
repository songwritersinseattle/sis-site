import { useFetcher } from "react-router";
import { mergeForm, useStore } from "@tanstack/react-form";
import { useTransform } from "@tanstack/react-form-remix";
import type z from "zod";
import { SlugChangeWarning } from "~/components/admin/SlugChangeWarning";
import { Box } from "~/components/ui/Box";
import { FormStateProp, useAppForm } from "~/lib/form-contexts";
import type { ContentLinkers } from "~/lib/contentAdmin.server";
import type { TermOption } from "~/lib/postAdmin.server";
import type { PublicUserSearchResult } from "~/lib/users.server";
import { POST_IMAGE_BASE_URL } from "~/lib/imagePaths";
import { postFormOptions, postFormSchema } from "../postForm";
import { TermPicker } from "./TermPicker";

type Props = {
  actionName: "createPost" | "updatePost";
  submitLabel: string;
  initialValues: z.infer<typeof postFormSchema>;
  /** The mode the body opens in: see `markdownEditorMode`. */
  editorMode: "wysiwyg" | "source";
  /** Every tag and category that can be picked. */
  terms: TermOption[];
  /** Who `initialValues.authorUserId` is, for the author picker's chip. */
  initialAuthor: PublicUserSearchResult | null;
  /** The slug the post has now, when editing: changing it breaks links. */
  savedSlug?: string;
  /** What links to `savedSlug` today. */
  linkers?: ContentLinkers;
};

/**
 * Submits through its own fetcher, so a server-side error (see
 * postValidation.server.ts) is read back from that fetcher's
 * `.data.formState`, the same way the page and banner forms do.
 */
export function PostForm({
  actionName,
  submitLabel,
  initialValues,
  editorMode,
  terms,
  initialAuthor,
  savedSlug,
  linkers,
}: Props) {
  const fetcher = useFetcher<{
    formState?: FormStateProp<typeof postFormOptions>;
    ok?: boolean;
  }>();
  const saving = fetcher.state !== "idle";
  const saved =
    actionName === "updatePost" &&
    fetcher.state === "idle" &&
    fetcher.data?.ok === true;
  const isUpdate = actionName === "updatePost";

  const form = useAppForm({
    ...postFormOptions,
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
        {
          ...postFormSchema.encode(value),
          // No author crosses the wire as an empty string.
          authorUserId: value.authorUserId ?? "",
          _action: actionName,
        },
        { method: "post" },
      ),
  });

  const formErrors = useStore(form.store, (s) => s.errors);
  const slug = useStore(form.store, (s) => s.values.slug.trim());
  const published = useStore(form.store, (s) => s.values.published);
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
                    ? "The post's address, like our-first-post for /posts/our-first-post."
                    : "The post's address, like our-first-post for /posts/our-first-post. Leave blank to make it from the title."
                }
              />
            )}
          />

          {slugChanging && linkers && (
            <SlugChangeWarning
              from={`/posts/${savedSlug}`}
              to={`/posts/${slug}`}
              linkers={linkers}
            />
          )}

          <form.AppField
            name="body"
            children={(field) => (
              <field.MarkdownEditorField
                label="Body"
                defaultMode={editorMode}
                imageBaseUrl={POST_IMAGE_BASE_URL}
                imageUpload
              />
            )}
          />

          <form.AppField
            name="published"
            children={(field) => (
              <field.CheckboxField label="Published (uncheck to keep it as a draft that only editors can see)" />
            )}
          />

          {published && (
            <form.AppField
              name="publishedOn"
              children={(field) => (
                <field.TextField
                  label="Publish date"
                  type="date"
                  helpText="The date the post shows and is sorted by. Leave blank for today."
                />
              )}
            />
          )}

          <form.AppField
            name="authorUserId"
            children={(field) => (
              <field.UserPickerField
                label="Author"
                initialSelected={initialAuthor}
              />
            )}
          />

          <form.AppField
            name="authorName"
            children={(field) => (
              <field.TextField
                label="Byline"
                helpText="The name shown under the title. Leave blank to use the author's name."
              />
            )}
          />

          <form.AppField
            name="termIds"
            children={(field) => (
              <>
                <TermPicker
                  label="Categories"
                  noun="category"
                  terms={terms.filter((term) => term.kind === "category")}
                  value={field.state.value}
                  onChange={field.handleChange}
                />
                <TermPicker
                  label="Tags"
                  noun="tag"
                  terms={terms.filter((term) => term.kind === "tag")}
                  value={field.state.value}
                  onChange={field.handleChange}
                />
              </>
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
