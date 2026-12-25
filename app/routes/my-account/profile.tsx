import { Link } from "react-router";
import { errors } from "~/lib/errors";
import { setUserMailingListOptIn, updateUserProfile } from "~/lib/users.server";
import { userContext } from "~/lib/auth-context";
import { Box } from "~/components/ui/Box";
import {
  ProfileForm,
  profileFormSchema,
  serverValidateProfile,
} from "~/components/profile/ProfileForm";
import { NotificationPreferencesForm } from "~/components/profile/NotificationPreferencesForm";
import { MailingListPreferenceForm } from "./components/MailingListPreferenceForm";
import { formStateFromError } from "~/lib/formErrors";
import { enqueueListmonkSync } from "~/lib/listmonk.server";
import {
  ALL_NOTIFICATION_TYPES,
  type NotificationType,
} from "~/lib/notifications";
import {
  getEnabledNotificationTypes,
  setEnabledNotificationTypes,
} from "~/lib/notifications.server";
import { getAbility } from "~/lib/ability.server";
import { profilePhotoAction } from "~/lib/profilePhoto.server";
import { getProfileLinks, profileLinksAction } from "~/lib/profileLinks.server";
import { readDbContext } from "~/lib/db-context";
import { ProfileLinksForm } from "~/components/profile/ProfileLinksForm";
import { ProfilePhotoEditor } from "~/components/profile/ProfilePhotoEditor";
import { Route } from "./+types/profile";

export async function loader({ context }: Route.LoaderArgs) {
  const user = context.get(userContext)!;

  return {
    user,
    links: await getProfileLinks(user.id, context.get(readDbContext)),
    enabledNotificationTypes: await getEnabledNotificationTypes(user.id),
    // The *Reported types only ever fire for superadmins (the moderation
    // queues' audience) — no point offering the checkboxes to anyone else.
    visibleNotificationTypes: (await getAbility(context)).canAll(
      "manage",
      "User",
    )
      ? ALL_NOTIFICATION_TYPES
      : ALL_NOTIFICATION_TYPES.filter(
          (t) =>
            t !== "commentReported" &&
            t !== "messageReported" &&
            t !== "classifiedAdReported",
        ),
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const formData = await request.formData();
  const actionType = formData.get("_action") as string;

  const photoResult = await profilePhotoAction(
    actionType,
    formData,
    context.get(userContext)!.id,
  );
  if (photoResult) return photoResult;

  const linksResult = await profileLinksAction(
    actionType,
    formData,
    context.get(userContext)!.id,
  );
  if (linksResult) return linksResult;

  switch (actionType) {
    case "updateProfile": {
      const currentUser = context.get(userContext)!;
      try {
        const validatedData = await serverValidateProfile(formData);
        const parsedData = profileFormSchema.parse(validatedData);
        await updateUserProfile(currentUser.id, parsedData);
        await enqueueListmonkSync({
          email: currentUser.email,
          name: parsedData.name,
          mailingListOptIn: currentUser.mailingListOptIn,
        }).catch((e) => {
          errors.report(e, { tags: { area: "mailingListSync" } });
          console.error(e);
        });
      } catch (e) {
        return { profileFormState: formStateFromError(e) };
      }
      return { ok: true };
    }

    case "updateMailingListPreference": {
      const currentUser = context.get(userContext)!;
      const mailingListOptIn = formData.get("mailingListOptIn") === "true";
      await setUserMailingListOptIn(currentUser.id, mailingListOptIn);
      await enqueueListmonkSync({
        email: currentUser.email,
        name: currentUser.name,
        mailingListOptIn,
      }).catch((e) => {
        errors.report(e, { tags: { area: "mailingListSync" } });
        console.error(e);
      });
      return { ok: true };
    }

    case "updateNotificationPreferences": {
      const currentUser = context.get(userContext)!;
      const enabledTypes = formData
        .getAll("enabledTypes")
        .filter((t): t is NotificationType =>
          ALL_NOTIFICATION_TYPES.includes(t as NotificationType),
        );
      await setEnabledNotificationTypes(currentUser.id, enabledTypes);
      return { ok: true };
    }

    default:
      throw new Response("Bad Request", { status: 400 });
  }
}

export default function MyAccountProfile({ loaderData }: Route.ComponentProps) {
  const { user, links, enabledNotificationTypes, visibleNotificationTypes } =
    loaderData;

  return (
    <>
      <div className="prose prose-lg prose-sis-red prose-headings:font-serif mb-6">
        <h2>Profile</h2>
      </div>

      <Box className="mb-6">
        Email: {user.email}{" "}
        <Link to="/my-account/security" className="underline">
          Change email
        </Link>
        <br />
        Roles: {user.roles?.join(", ") || "None"}
      </Box>

      <Box className="mb-6">
        <div className="prose prose-headings:font-serif mb-4">
          <h3>Profile</h3>
        </div>

        <ProfilePhotoEditor image={user.image ?? null} />

        <ProfileForm
          name={user.name}
          bio={user.bio ?? null}
          profileVisibility={user.profileVisibility}
        />
      </Box>

      <Box className="mb-6">
        <div className="prose prose-headings:font-serif mb-4">
          <h3>Links</h3>
          <p>
            Your music, social media and website. They appear on{" "}
            <Link to={`/members/${user.id}`}>your profile page</Link>, to
            whoever you&rsquo;ve allowed to see it.
          </p>
        </div>

        <ProfileLinksForm links={links} />
      </Box>

      <Box className="mb-6">
        <div className="prose prose-headings:font-serif mb-4">
          <h3>Mailing List</h3>
        </div>

        <MailingListPreferenceForm mailingListOptIn={user.mailingListOptIn} />
      </Box>

      <Box>
        <div className="prose prose-headings:font-serif mb-4">
          <h3>Notifications</h3>
        </div>

        <NotificationPreferencesForm
          enabledTypes={enabledNotificationTypes}
          visibleTypes={visibleNotificationTypes}
        />
      </Box>
    </>
  );
}
