import { useEffect } from "react";
import { FormErrors } from "~/components/forms/FormErrors";
import { useAppForm } from "~/lib/form-contexts";
import type { ProfileLink } from "~/lib/profileLinks";
import { useFormFetcher } from "~/lib/useFormFetcher";
import {
  encodeProfileLinkRows,
  ProfileLinksEditor,
  toProfileLinkRows,
} from "./ProfileLinksEditor";

/**
 * Edits a member's whole list of profile links; saving replaces it. Posts
 * `_action=updateProfileLinks` to the current route (see profileLinksAction).
 */
export function ProfileLinksForm({ links }: { links: ProfileLink[] }) {
  const { fetcher, saved, errors } = useFormFetcher();

  const form = useAppForm({
    defaultValues: { links: toProfileLinkRows(links) },
    onSubmit: ({ value }) =>
      fetcher.submit(
        {
          _action: "updateProfileLinks",
          links: encodeProfileLinkRows(value.links),
        },
        { method: "post" },
      ),
  });

  // After a save, show what was stored (addresses are tidied up server-side),
  // replacing the edited rows. Keyed on the content, so reloading the page's
  // data for some other form leaves unsaved edits alone.
  const stored = JSON.stringify(links);
  useEffect(() => {
    form.reset({
      links: toProfileLinkRows(JSON.parse(stored) as ProfileLink[]),
    });
  }, [form, stored]);

  return (
    <form.AppForm>
      <form.Form method="post">
        <form.Field
          name="links"
          children={(field) => (
            <ProfileLinksEditor
              rows={field.state.value}
              onChange={field.handleChange}
            />
          )}
        />

        <FormErrors errors={errors} />

        <div className="flex items-center gap-3">
          <form.SubmitButton>Save links</form.SubmitButton>
          {saved && <span className="text-green-700 text-sm">Saved!</span>}
        </div>
      </form.Form>
    </form.AppForm>
  );
}
