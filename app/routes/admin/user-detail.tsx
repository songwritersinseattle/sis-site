import { getUserPhotoUrls } from "~/lib/userPhotos.server";
import { redirect, useFetcher } from "react-router";
import { useState } from "react";
import { mergeForm } from "@tanstack/react-form";
import { useTransform } from "@tanstack/react-form-remix";
import { type Role } from "~/lib/db/authSchema";
import { requireCanAllMiddleware } from "~/lib/auth-middleware";
import { userContext } from "~/lib/auth-context";
import {
  deactivateUsers,
  deleteUser,
  reactivateUsers,
  setUserEmailVerified,
  setUserRoles,
  updateUserProfile,
} from "~/lib/users.server";
import { readDbContext } from "~/lib/db-context";
import { ROLES } from "~/lib/db/authSchema";
import { Breadcrumbs } from "~/components/ui/Breadcrumbs";
import { Box } from "~/components/ui/Box";
import { Button } from "~/components/ui/Button";
import { ConfirmDialog } from "~/components/ui/ConfirmDialog";
import {
  ProfileForm,
  profileFormSchema,
  serverValidateProfile,
} from "~/components/profile/ProfileForm";
import { ProfilePhotoEditor } from "~/components/profile/ProfilePhotoEditor";
import { profilePhotoAction } from "~/lib/profilePhoto.server";
import { getProfileLinks, profileLinksAction } from "~/lib/profileLinks.server";
import { ProfileLinksForm } from "~/components/profile/ProfileLinksForm";
import { NotificationPreferencesForm } from "~/components/profile/NotificationPreferencesForm";
import { formStateFromError } from "~/lib/formErrors";
import { useAppForm } from "~/lib/form-contexts";
import {
  ALL_NOTIFICATION_TYPES,
  type NotificationType,
} from "~/lib/notifications";
import {
  getEnabledNotificationTypes,
  setEnabledNotificationTypes,
} from "~/lib/notifications.server";
import { Route } from "./+types/user-detail";
import { ImpersonateUserBox } from "./components/ImpersonateUserBox";
import { findUserById } from "~/lib/repositories/user.server";
import { listRolesOfUser } from "~/lib/repositories/userRoles.server";

export const middleware = [requireCanAllMiddleware("manage", "User")];

const ALL_ROLES: Role[] = [...ROLES];

export async function loader({ context, params }: Route.LoaderArgs) {
  const db = context.get(readDbContext);
  const currentUserId = context.get(userContext)!.id;

  const targetUser = await findUserById(db, params.userId);
  if (!targetUser) throw new Response("Not Found", { status: 404 });

  const roles = await listRolesOfUser(db, params.userId);

  const photos = await getUserPhotoUrls([targetUser.id], db, "large");

  return {
    user: {
      ...targetUser,
      image: photos.get(targetUser.id) ?? null,
      roles: roles.map((r) => r.role as Role),
    },
    currentUserId,
    links: await getProfileLinks(params.userId, db),
    enabledNotificationTypes: await getEnabledNotificationTypes(params.userId),
  };
}

export async function action({ context, request, params }: Route.ActionArgs) {
  const db = context.get(readDbContext);
  const currentUserId = context.get(userContext)!.id;

  const isSelf = params.userId === currentUserId;
  const formData = await request.formData();
  const actionType = formData.get("_action") as string;

  const photoResult = await profilePhotoAction(
    actionType,
    formData,
    params.userId,
    currentUserId,
  );
  if (photoResult) return photoResult;

  const linksResult = await profileLinksAction(
    actionType,
    formData,
    params.userId,
  );
  if (linksResult) return linksResult;

  switch (actionType) {
    case "updateProfile": {
      try {
        const validatedData = await serverValidateProfile(formData);
        const parsedData = profileFormSchema.parse(validatedData);
        await updateUserProfile(params.userId, parsedData);
      } catch (e) {
        return { profileFormState: formStateFromError(e) };
      }
      return { ok: true };
    }

    case "updateNotificationPreferences": {
      const enabledTypes = formData
        .getAll("enabledTypes")
        .filter((t): t is NotificationType =>
          ALL_NOTIFICATION_TYPES.includes(t as NotificationType),
        );
      await setEnabledNotificationTypes(params.userId, enabledTypes);
      return { ok: true };
    }

    case "updateRoles": {
      const submittedRoles = formData
        .getAll("roles")
        .filter((r): r is Role => ALL_ROLES.includes(r as Role));
      // Disabled checkboxes aren't submitted, so re-add superadmin when
      // editing one's own account to prevent accidentally dropping it.
      const finalRoles =
        isSelf && !submittedRoles.includes("superadmin")
          ? ([...submittedRoles, "superadmin"] as Role[])
          : submittedRoles;
      await setUserRoles(params.userId, finalRoles);
      return { ok: true };
    }
    case "toggleEmailVerification": {
      const targetUser = await findUserById(db, params.userId);
      if (!targetUser) throw new Response("Not Found", { status: 404 });
      await setUserEmailVerified(params.userId, !targetUser.emailVerified);
      return { ok: true };
    }
    case "deactivateUser": {
      if (isSelf) {
        throw new Response("Cannot suspend your own account", { status: 403 });
      }
      const reason = (formData.get("reason") as string | null)?.trim() || null;
      await deactivateUsers([params.userId], reason);
      return { ok: true };
    }
    case "reactivateUser": {
      await reactivateUsers([params.userId]);
      return { ok: true };
    }
    case "deleteUser": {
      if (isSelf) {
        throw new Response("Cannot delete your own account", { status: 403 });
      }
      await deleteUser(params.userId);
      return redirect("/admin/users");
    }
    default:
      throw new Response("Bad Request", { status: 400 });
  }
}

export default function UserDetail({ loaderData }: Route.ComponentProps) {
  const { user, links, currentUserId, enabledNotificationTypes } = loaderData;
  const isSelf = user.id === currentUserId;
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [suspendDialogOpen, setSuspendDialogOpen] = useState(false);
  const suspendFetcher = useFetcher<typeof action>();
  const rolesFetcher = useFetcher<typeof action>();
  const emailFetcher = useFetcher<typeof action>();
  const deleteFetcher = useFetcher<typeof action>();

  const rolesSaving = rolesFetcher.state !== "idle";
  const rolesSaved =
    rolesFetcher.state === "idle" && rolesFetcher.data?.ok === true;
  const emailSaving = emailFetcher.state !== "idle";
  const emailSaved =
    emailFetcher.state === "idle" && emailFetcher.data?.ok === true;

  const rolesForm = useAppForm({
    defaultValues: { roles: (user.roles ?? []) as string[] },
    transform: useTransform(
      (baseForm) =>
        mergeForm(baseForm, { values: { roles: user.roles ?? [] } }),
      [user.roles],
    ),
    onSubmit: ({ value }) => {
      const formData = new FormData();
      formData.set("_action", "updateRoles");
      for (const role of value.roles) {
        formData.append("roles", role);
      }
      rolesFetcher.submit(formData, { method: "post" });
    },
  });

  return (
    <div className="space-y-8">
      <Breadcrumbs
        items={[
          { label: "Admin", to: "/admin" },
          { label: "Users", to: "/admin/users" },
          { label: user.name },
        ]}
      />

      <Box>
        <h2 className="font-serif text-2xl font-bold">{user.name}</h2>
        <p className="text-gray-600">{user.email}</p>
        <p className="text-sm text-gray-500 mt-1">
          Joined {new Date(user.createdAt).toLocaleDateString()}
        </p>
      </Box>

      <Box>
        <h3 className="font-bold text-lg mb-4">Profile</h3>
        <ProfilePhotoEditor image={user.image ?? null} />
        <ProfileForm
          key={user.id}
          name={user.name}
          bio={user.bio ?? null}
          profileVisibility={user.profileVisibility}
        />
      </Box>

      <Box>
        <h3 className="font-bold text-lg mb-4">Links</h3>
        {/* Keyed so moving between users doesn't keep the last one's rows. */}
        <ProfileLinksForm key={user.id} links={links} />
      </Box>

      <Box>
        <h3 className="font-bold text-lg mb-4">Notifications</h3>
        <NotificationPreferencesForm enabledTypes={enabledNotificationTypes} />
      </Box>

      <Box>
        <h3 className="font-bold text-lg mb-4">Roles</h3>
        <rolesForm.AppForm>
          <rolesForm.Form noValidate>
            <div className="space-y-2 mb-4">
              <rolesForm.AppField
                name="roles"
                children={(field) => (
                  <field.CheckboxGroupField
                    label="Roles"
                    options={ALL_ROLES.map((role) => ({
                      value: role,
                      label: role,
                      disabled: isSelf && role === "superadmin",
                    }))}
                  />
                )}
              />
            </div>
            <div className="flex items-center gap-3">
              <rolesForm.SubmitButton
                disabled={rolesSaving}
                submittingContent="Saving…"
              >
                Save Roles
              </rolesForm.SubmitButton>
              {rolesSaved && (
                <span className="text-green-700 text-sm">Saved!</span>
              )}
            </div>
          </rolesForm.Form>
        </rolesForm.AppForm>
      </Box>

      <Box>
        <h3 className="font-bold text-lg mb-2">Email Verification</h3>
        <p className="mb-4">
          Status:{" "}
          <strong>{user.emailVerified ? "Verified" : "Not verified"}</strong>
        </p>
        <div className="flex items-center gap-3">
          <Button
            type="button"
            disabled={emailSaving}
            onClick={() =>
              emailFetcher.submit(
                { _action: "toggleEmailVerification" },
                { method: "post" },
              )
            }
          >
            {emailSaving
              ? "Saving…"
              : user.emailVerified
                ? "Mark as Unverified"
                : "Mark as Verified"}
          </Button>
          {emailSaved && <span className="text-green-700 text-sm">Saved!</span>}
        </div>
      </Box>

      <ImpersonateUserBox user={user} />

      <Box>
        <h3 className="font-bold text-lg mb-2">Account Status</h3>
        <p className="mb-4">
          Status: <strong>{user.banned ? "Suspended" : "Active"}</strong>
          {user.banned && user.banReason && (
            <span className="text-gray-600"> — {user.banReason}</span>
          )}
        </p>
        {isSelf ? (
          <p className="text-sm text-gray-500">
            You cannot suspend your own account.
          </p>
        ) : user.banned ? (
          <Button
            type="button"
            disabled={suspendFetcher.state !== "idle"}
            onClick={() =>
              suspendFetcher.submit(
                { _action: "reactivateUser" },
                { method: "post" },
              )
            }
          >
            Reactivate Account
          </Button>
        ) : (
          <>
            <Button
              type="button"
              className="bg-red-600 hover:bg-red-800"
              disabled={suspendFetcher.state !== "idle"}
              onClick={() => setSuspendDialogOpen(true)}
            >
              Suspend Account
            </Button>
            <ConfirmDialog
              open={suspendDialogOpen}
              onOpenChange={setSuspendDialogOpen}
              title="Suspend account?"
              description={
                <>
                  <strong>{user.name}</strong> will be signed out immediately
                  and can't sign back in until the account is reactivated.
                </>
              }
              confirmLabel="Suspend"
              destructive
              onConfirm={async () => {
                await suspendFetcher.submit(
                  { _action: "deactivateUser" },
                  { method: "post" },
                );
              }}
            />
          </>
        )}
      </Box>

      <Box variant="danger">
        <h3 className="font-bold text-lg mb-2 text-red-600">Danger Zone</h3>
        {isSelf ? (
          <p className="text-sm text-gray-500">
            You cannot delete your own account.
          </p>
        ) : (
          <>
            <Button
              type="button"
              className="bg-red-600 hover:bg-red-800"
              onClick={() => setDeleteDialogOpen(true)}
            >
              Delete User
            </Button>
            <ConfirmDialog
              open={deleteDialogOpen}
              onOpenChange={setDeleteDialogOpen}
              title="Delete user?"
              description={
                <>
                  Are you sure you want to delete <strong>{user.name}</strong>?
                  This cannot be undone.
                </>
              }
              confirmLabel="Delete"
              destructive
              onConfirm={async () => {
                await deleteFetcher.submit(
                  { _action: "deleteUser" },
                  { method: "post" },
                );
              }}
            />
          </>
        )}
      </Box>
    </div>
  );
}
