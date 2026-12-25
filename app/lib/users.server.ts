import type { AppAbility } from "~/lib/abilities";
import { detachAttachments } from "~/lib/attachments.server";
import { fileStore } from "~/lib/storage.server";
import { getUserPhotoUrls, withUserPhotos } from "~/lib/userPhotos.server";
import { db, type DbOrTx } from "~/lib/db";
import { user } from "~/lib/db/schema";
import type { Role } from "~/lib/db/authSchema";
import type { ApplicantProfile } from "~/lib/events/display";
import { listAdIdsOfPoster } from "~/lib/repositories/classifiedAds.server";
import {
  deleteRolesOfUser,
  insertRoles,
} from "~/lib/repositories/userRoles.server";
import { deleteSessionsOfUsers } from "~/lib/repositories/session.server";
import {
  deleteUserById,
  findProfileRow,
  listUserBios,
  listVisibleUserIds,
  searchUsersByNameOrEmail,
  updateUser,
  updateUsers,
} from "~/lib/repositories/user.server";

export type UserSearchResult = {
  id: string;
  name: string;
  email: string;
  image: string | null;
};

// The shape actually sent over the wire (api/user-search.ts) — email is
// only included for a caller trusted enough to read back another member's
// email address (site-wide admins); a plain host can still search by name
// to find someone, just without seeing their email (#269).
export type PublicUserSearchResult = Omit<UserSearchResult, "email"> & {
  email?: string;
};

/**
 * Name/email substring search backing the admin "pick a person" typeahead
 * (#269, api/user-search.ts) — lets an admin grant a capability by finding
 * someone by name instead of needing to already know their exact account
 * email. Requires 2+ characters and caps results at 10: this is a
 * typeahead over the member list, not a general directory search.
 */
export async function searchUsers(
  query: string,
  dbOrTx: DbOrTx = db,
): Promise<UserSearchResult[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  const pattern = `%${trimmed}%`;
  const rows = await searchUsersByNameOrEmail(dbOrTx, pattern, 10);
  return withUserPhotos(rows, dbOrTx);
}

/**
 * Batch profile lookup backing attachApplicantProfiles
 * (applicantProfile.server.ts) — one query for a whole request list instead
 * of one per row.
 */
export async function getUserProfilesByIds(
  ids: string[],
  dbOrTx: DbOrTx = db,
): Promise<Map<string, ApplicantProfile>> {
  if (ids.length === 0) return new Map();

  const [rows, photos] = await Promise.all([
    listUserBios(dbOrTx, ids),
    getUserPhotoUrls(ids, dbOrTx, "large"),
  ]);
  return new Map(
    rows.map((r) => [r.id, { image: photos.get(r.id) ?? null, bio: r.bio }]),
  );
}

export type PublicProfile = {
  id: string;
  name: string;
  image: string | null;
  bio: string | null;
};

/**
 * Loads a member's public profile page (#196), enforcing profileVisibility:
 * "public" is visible to anyone, "members" only to a signed-in viewer, and
 * "invisible" to no one but the profile's own owner or a site admin. A
 * viewer who isn't entitled to see the profile gets null — same as "no such
 * user" — so a private profile isn't distinguishable from a nonexistent one.
 *
 * Also hides a deactivated (banned) account the same way "invisible" does
 * (still visible to admins) — the member directory (#335) already excludes
 * these from its listing, but that's cosmetic on its own: without this
 * check, the profile page (and from there, messaging, #196/#340) stayed
 * fully reachable for anyone who already had or guessed the URL.
 *
 * `viaClassifiedAd` is for messaging a member about a classified ad they
 * posted (#205): posting one is how they chose to be contacted, so their
 * profileVisibility doesn't apply. A deactivated or unclaimed account is
 * still hidden.
 */
export async function getPublicProfile(
  userId: string,
  viewer: { id: string } | null,
  ability: AppAbility,
  dbOrTx: DbOrTx = db,
  { viaClassifiedAd = false }: { viaClassifiedAd?: boolean } = {},
): Promise<PublicProfile | null> {
  const row = await findProfileRow(dbOrTx, userId);
  if (!row) return null;

  // Your own profile, or anyone's for a user admin, is always reachable.
  if (!ability.canOne("read", "User", { id: row.id })) {
    if (!row.claimed) return null;
    if (row.banned) return null;
    if (!viaClassifiedAd) {
      if (row.profileVisibility === "invisible") return null;
      if (row.profileVisibility === "members" && !viewer) return null;
    }
  }

  const {
    profileVisibility: _profileVisibility,
    banned: _banned,
    claimed: _claimed,
    ...profile
  } = row;
  const photos = await getUserPhotoUrls([row.id], dbOrTx, "large");
  return { ...profile, image: photos.get(row.id) ?? null };
}

/**
 * Which of these users' /members/:userId pages would load for the viewer, so
 * a list of people never links to (or shows the avatar of) a profile that
 * would 404. Same rules as {@link getPublicProfile} for a non-admin viewer:
 * "public" profiles are visible to anyone, "members" ones only to a signed-in
 * viewer (`viewerId` non-null), "invisible" never, and a deactivated or
 * unclaimed account is hidden — except the viewer's own profile, which is
 * always reachable. Admins' extra reach isn't modeled, to keep the rule
 * simple.
 */
export async function getLinkableProfileIds(
  userIds: string[],
  viewerId: string | null,
  dbOrTx: DbOrTx = db,
): Promise<Set<string>> {
  const ids = [...new Set(userIds)];
  if (ids.length === 0) return new Set();
  const rows = await listVisibleUserIds(
    dbOrTx,
    ids,
    viewerId ? ["public", "members"] : ["public"],
  );
  const linkable = new Set(rows.map((r) => r.id));
  if (viewerId && ids.includes(viewerId)) linkable.add(viewerId);
  return linkable;
}

/**
 * Suspends accounts (better-auth's `banned`) — shared by the admin users
 * list's bulk deactivate and the message-reports queue (#201). Also deletes
 * their sessions, as the plugin's own banUser() endpoint does, so a
 * still-logged-in account is cut off immediately, not just at next sign-in.
 */
export async function deactivateUsers(
  userIds: string[],
  reason: string | null,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  if (userIds.length === 0) return;
  await updateUsers(dbOrTx, userIds, { banned: true, banReason: reason });
  await deleteSessionsOfUsers(dbOrTx, userIds);
}

/** Reverses deactivateUsers — clears the ban so the accounts can sign in again. */
export async function reactivateUsers(
  userIds: string[],
  dbOrTx: DbOrTx = db,
): Promise<void> {
  if (userIds.length === 0) return;
  await updateUsers(dbOrTx, userIds, {
    banned: false,
    banReason: null,
    banExpires: null,
  });
}

type UserUpdate = Partial<Omit<typeof user.$inferInsert, "id">>;

/** Updates a user's own profile fields (name, contact info, and so on). */
export async function updateUserProfile(
  userId: string,
  values: UserUpdate,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await updateUser(dbOrTx, userId, values);
}

export async function setUserMailingListOptIn(
  userId: string,
  mailingListOptIn: boolean,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await updateUserProfile(userId, { mailingListOptIn }, dbOrTx);
}

export async function setUserEmailVerified(
  userId: string,
  emailVerified: boolean,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await updateUserProfile(userId, { emailVerified }, dbOrTx);
}

/**
 * Replaces a user's roles with exactly `roles`. Callers decide which roles
 * are allowed (for example, an admin editing themselves keeps superadmin).
 */
export async function setUserRoles(
  userId: string,
  roles: Role[],
  dbOrTx: DbOrTx = db,
): Promise<void> {
  // Atomic: a failure between the delete and the insert must not leave the
  // user with no roles at all.
  await dbOrTx.transaction(async (tx) => {
    await deleteRolesOfUser(tx, userId);
    if (roles.length > 0) {
      await insertRoles(
        tx,
        roles.map((role) => ({ userId, role })),
      );
    }
  });
}

/**
 * Deletes a user. Throws if rows with a foreign key to them (registrations,
 * payments) block the delete, rather than silently doing nothing.
 */
export async function deleteUser(
  userId: string,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  const keys = await dbOrTx.transaction(async (tx) => {
    // Attachments have no foreign key to their record, so nothing cascades to
    // them: the member's own photo, and the photos of the classified ads they
    // posted (which do cascade with them) have to be detached here. Collect the
    // stored files to delete, then delete them once the user is really gone: a
    // delete that's blocked mustn't cost them their files.
    //
    // The blobs they merely uploaded stay: blobs.createdById is set null, so a
    // file attached to someone else's record (a banner they uploaded for an
    // event) outlives them, and one nothing is attached to is picked up by the
    // unattached-blobs sweep.
    const ads = await listAdIdsOfPoster(tx, userId);
    const keys = await detachAttachments("user", userId, tx);
    for (const ad of ads) {
      keys.push(...(await detachAttachments("classified_ad", ad.id, tx)));
    }
    await deleteUserById(tx, userId);
    return keys;
  });
  for (const key of new Set(keys)) await fileStore.delete(key);
}

/** Marks first-login account setup as skipped, without changing the profile. */
export async function skipAccountSetup(
  userId: string,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await updateUserProfile(
    userId,
    { accountSetupCompletedAt: new Date() },
    dbOrTx,
  );
}

/** Saves the first-login account setup form and marks setup as complete. */
export async function completeAccountSetup(
  userId: string,
  values: UserUpdate,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await updateUserProfile(
    userId,
    { ...values, accountSetupCompletedAt: new Date() },
    dbOrTx,
  );
}
