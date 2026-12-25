import { Link, redirect } from "react-router";
import { errors } from "~/lib/errors";
import { completeAccountSetup, skipAccountSetup } from "~/lib/users.server";
import { userContext } from "~/lib/auth-context";
import { requireAuthMiddleware } from "~/lib/auth-middleware";
import { Box } from "~/components/ui/Box";
import {
  AccountSetupForm,
  accountSetupFormSchema,
  serverValidateAccountSetup,
} from "./components/AccountSetupForm";
import { SkipSetupButton } from "./components/SkipSetupButton";
import { formStateFromError } from "~/lib/formErrors";
import { enqueueListmonkSync } from "~/lib/listmonk.server";
import {
  isNotificationEnabled,
  setNotificationEnabled,
} from "~/lib/notifications.server";
import { profilePhotoAction } from "~/lib/profilePhoto.server";
import { readDbContext } from "~/lib/db-context";
import {
  profileLinksCodec,
  profileLinksErrorMessage,
} from "~/lib/profileLinks";
import { getProfileLinks, setProfileLinks } from "~/lib/profileLinks.server";
import { ProfilePhotoEditor } from "~/components/profile/ProfilePhotoEditor";
import { Route } from "./+types/index";

export const middleware = [requireAuthMiddleware];

export function meta() {
  return [
    { title: "Finish setting up your account – Songwriters in Seattle" },
    { name: "robots", content: "noindex" },
  ];
}

export async function loader({ context }: Route.LoaderArgs) {
  const user = context.get(userContext)!;
  const newEventNotifications = await isNotificationEnabled(
    user.id,
    "newEvent",
  );
  // Existing members come through setup too, and may already have some.
  const links = await getProfileLinks(user.id, context.get(readDbContext));
  return { user, newEventNotifications, links };
}

export async function action({ request, context }: Route.ActionArgs) {
  const currentUser = context.get(userContext)!;
  const formData = await request.formData();
  const actionType = formData.get("_action") as string;

  const photoResult = await profilePhotoAction(
    actionType,
    formData,
    currentUser.id,
  );
  if (photoResult) return photoResult;

  if (actionType === "skip") {
    await skipAccountSetup(currentUser.id);
    return redirect("/");
  }

  try {
    const validatedData = await serverValidateAccountSetup(formData, {
      booleans: ["mailingListOptIn", "newEventNotifications"],
    });
    const { newEventNotifications, ...parsedData } =
      accountSetupFormSchema.parse(validatedData);
    // Absent from a stale client's submission: leave their links alone.
    const rawLinks = formData.get("links");
    const links =
      rawLinks === null ? null : profileLinksCodec.safeDecode(String(rawLinks));
    if (links && !links.success) {
      return { error: profileLinksErrorMessage(links.error) };
    }
    // Before setup is marked complete, so a failure here brings them back.
    if (links) await setProfileLinks(currentUser.id, links.data);
    await completeAccountSetup(currentUser.id, parsedData);
    await setNotificationEnabled(
      currentUser.id,
      "newEvent",
      newEventNotifications,
    );
    await enqueueListmonkSync({
      email: currentUser.email,
      name: parsedData.name,
      mailingListOptIn: parsedData.mailingListOptIn,
    }).catch((e) => {
      errors.report(e, { tags: { area: "mailingListSync" } });
      console.error(e);
    });
  } catch (e) {
    return { formState: formStateFromError(e) };
  }

  return redirect("/");
}

export default function AccountSetup({ loaderData }: Route.ComponentProps) {
  const { user, newEventNotifications, links } = loaderData;

  return (
    <>
      <div className="flex justify-end mb-4">
        <Link to="/logout" className="text-sm underline">
          Log out
        </Link>
      </div>

      <div className="prose prose-lg prose-sis-red prose-headings:font-serif mb-6">
        <h2>Finish setting up your account</h2>
        <p>
          Tell us a bit about yourself, and let us know whether you&rsquo;d like
          occasional emails from us.
        </p>
      </div>

      <Box className="mb-4">
        <ProfilePhotoEditor image={user.image ?? null} />

        <AccountSetupForm
          name={user.name}
          bio={user.bio ?? null}
          mailingListOptIn={user.mailingListOptIn}
          profileVisibility={user.profileVisibility}
          newEventNotifications={newEventNotifications}
          links={links}
        />
      </Box>

      <div className="flex justify-center">
        <SkipSetupButton />
      </div>
    </>
  );
}
