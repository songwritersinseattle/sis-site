import { FormErrors } from "~/components/forms/FormErrors";
import { useFormFetcher } from "~/lib/useFormFetcher";
import { formOptions } from "@tanstack/react-form";
import { createServerValidate } from "@tanstack/react-form-remix";
import { createInsertSchema } from "drizzle-zod";
import z from "zod";
import { user } from "~/lib/db/authSchema";
import { useAppForm } from "~/lib/form-contexts";
import { stringOrNullCodec } from "~/lib/zod-utils";

export const profileFormSchema = createInsertSchema(user, {
  bio: stringOrNullCodec,
  profileVisibility: z.enum(["public", "members", "invisible"]),
}).pick({
  name: true,
  bio: true,
  profileVisibility: true,
});

export const profileFormOptions = formOptions({
  defaultValues: {
    name: "",
    bio: null,
    profileVisibility: "members",
  } as z.infer<typeof profileFormSchema>,
});

const PROFILE_VISIBILITY_OPTIONS = [
  { value: "public", label: "Visible to anyone on the Internet" },
  { value: "members", label: "Visible to logged-in members" },
  { value: "invisible", label: "Invisible" },
];

export const serverValidateProfile = createServerValidate({
  ...profileFormOptions,
  onServerValidate: ({ value }) => {
    if (!value.name.trim()) return "Name is required";
  },
});

type Props = {
  name: string;
  bio: string | null;
  profileVisibility: "public" | "members" | "invisible";
};

/**
 * Posts `_action=updateProfile` to the current route, which answers with
 * `{ ok: true }` or, if serverValidateProfile rejects it,
 * `{ profileFormState }`.
 */
export function ProfileForm({ name, bio, profileVisibility }: Props) {
  const { fetcher, saved, errors } = useFormFetcher();

  const form = useAppForm({
    ...profileFormOptions,
    defaultValues: {
      name,
      bio,
      profileVisibility,
    } as z.infer<typeof profileFormSchema>,
    onSubmit: ({ value }) =>
      fetcher.submit(
        { ...profileFormSchema.encode(value), _action: "updateProfile" },
        { method: "POST" },
      ),
  });
  return (
    <form.AppForm>
      <form.Form method="post">
        <input type="hidden" name="_action" value="updateProfile" />

        <form.AppField
          name="name"
          children={(field) => <field.TextField label="Name" required />}
        />

        <form.AppField
          name="bio"
          children={(field) => <field.MarkdownEditorField label="Bio" />}
        />

        <form.AppField
          name="profileVisibility"
          children={(field) => (
            <field.RadioGroupField
              label="Who can see your public profile page"
              options={PROFILE_VISIBILITY_OPTIONS}
            />
          )}
        />

        <FormErrors errors={errors} />

        <div className="flex items-center gap-3">
          <form.SubmitButton>Save</form.SubmitButton>
          {saved && <span className="text-green-700 text-sm">Saved!</span>}
        </div>
      </form.Form>
    </form.AppForm>
  );
}
