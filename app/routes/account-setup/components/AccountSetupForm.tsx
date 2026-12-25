import { FormErrors } from "~/components/forms/FormErrors";
import { useFormFetcher } from "~/lib/useFormFetcher";
import { formOptions } from "@tanstack/react-form";
import { createServerValidate } from "@tanstack/react-form-remix";
import { createInsertSchema } from "drizzle-zod";
import z from "zod";
import {
  encodeProfileLinkRows,
  ProfileLinksEditor,
  toProfileLinkRows,
  type ProfileLinkRow,
} from "~/components/profile/ProfileLinksEditor";
import { user } from "~/lib/db/authSchema";
import type { ProfileLink } from "~/lib/profileLinks";
import { useAppForm } from "~/lib/form-contexts";
import { stringOrNullCodec } from "~/lib/zod-utils";
import { NOTIFICATION_TYPES } from "~/lib/notifications";

// newEventNotifications isn't a `user` column — it reads/writes the generic
// notification_overrides table (~/lib/notifications.server) via the
// "newEvent" type in the NOTIFICATION_TYPES registry, the same mechanism
// the my-account preferences form uses. It's `.extend`ed onto the
// drizzle-zod-derived schema rather than picked from it.
export const accountSetupFormSchema = createInsertSchema(user, {
  bio: stringOrNullCodec,
  // Override drizzle-zod's default-having-column inference, which makes
  // these optional (the DB can supply its own default) — the form always
  // submits an explicit value, so keep them required here.
  mailingListOptIn: z.boolean(),
  profileVisibility: z.enum(["public", "members", "invisible"]),
})
  .pick({
    name: true,
    bio: true,
    mailingListOptIn: true,
    profileVisibility: true,
  })
  .extend({
    newEventNotifications: z.boolean(),
  });

export const accountSetupFormOptions = formOptions({
  defaultValues: {
    name: "",
    bio: null,
    mailingListOptIn: false,
    profileVisibility: "members",
    newEventNotifications: false,
  } as z.infer<typeof accountSetupFormSchema>,
});

const PROFILE_VISIBILITY_OPTIONS = [
  { value: "public", label: "Visible to anyone on the Internet" },
  { value: "members", label: "Visible to logged-in members" },
  { value: "invisible", label: "Invisible" },
];

export const serverValidateAccountSetup = createServerValidate({
  ...accountSetupFormOptions,
  onServerValidate: ({ value }) => {
    if (!value.name.trim()) return "Name is required";
  },
});

type Props = {
  name: string;
  bio: string | null;
  mailingListOptIn: boolean;
  profileVisibility: "public" | "members" | "invisible";
  newEventNotifications: boolean;
  links: ProfileLink[];
};

// Links aren't in accountSetupFormSchema: they're rows in their own table,
// submitted as one JSON value that the action reads with profileLinksCodec.
type FormValues = z.infer<typeof accountSetupFormSchema> & {
  links: ProfileLinkRow[];
};

export function AccountSetupForm({
  name,
  bio,
  mailingListOptIn,
  profileVisibility,
  newEventNotifications,
  links,
}: Props) {
  const { fetcher, errors } = useFormFetcher();

  const form = useAppForm({
    ...accountSetupFormOptions,
    defaultValues: {
      name,
      bio,
      mailingListOptIn,
      profileVisibility,
      newEventNotifications,
      links: toProfileLinkRows(links),
    } as FormValues,
    onSubmit: ({ value: { links: rows, ...profile } }) =>
      fetcher.submit(
        {
          ...accountSetupFormSchema.encode(profile),
          links: encodeProfileLinkRows(rows),
          _action: "completeSetup",
        },
        { method: "POST" },
      ),
  });

  return (
    <form.AppForm>
      <form.Form method="post">
        <input type="hidden" name="_action" value="completeSetup" />

        <form.AppField
          name="name"
          children={(field) => <field.TextField label="Name" required />}
        />

        <form.AppField
          name="bio"
          children={(field) => <field.MarkdownEditorField label="Bio" />}
        />

        <fieldset className="border-0 p-0 mb-4">
          <legend className="block font-bold mb-1 p-0">Links (optional)</legend>
          <p className="text-sm text-gray-600 mb-3">
            Your music, social media and website, to show on your profile page.
          </p>
          <form.Field
            name="links"
            children={(field) => (
              <ProfileLinksEditor
                rows={field.state.value}
                onChange={field.handleChange}
              />
            )}
          />
        </fieldset>

        <form.AppField
          name="profileVisibility"
          children={(field) => (
            <field.RadioGroupField
              label="Who can see your public profile page"
              options={PROFILE_VISIBILITY_OPTIONS}
            />
          )}
        />

        <form.AppField
          name="mailingListOptIn"
          children={(field) => (
            <field.CheckboxField label="Email me occasional updates from Songwriters in Seattle" />
          )}
        />

        <form.AppField
          name="newEventNotifications"
          children={(field) => (
            <field.CheckboxField
              label={`Email me when ${NOTIFICATION_TYPES.newEvent.label}`}
            />
          )}
        />

        <FormErrors errors={errors} />

        <div className="flex items-center gap-3 mt-4">
          <form.SubmitButton>Finish setup</form.SubmitButton>
        </div>
      </form.Form>
    </form.AppForm>
  );
}
