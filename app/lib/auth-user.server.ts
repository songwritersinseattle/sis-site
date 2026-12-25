import { getUserPhotoUrls } from "~/lib/userPhotos.server";
import { db, type DbOrTx } from "~/lib/db";
import type { Role } from "~/lib/db/authSchema";
import type { AuthUser } from "~/lib/auth-context";
import { findUserById } from "~/lib/repositories/user.server";
import { listRolesOfUser } from "~/lib/repositories/userRoles.server";

/**
 * Loads a user's full DB row plus their roles — the shape used app-wide as
 * `AuthUser`. Its `image` is their profile photo attachment, not the
 * `user.image` column (better-auth's, and unread). Consolidates the roles-query that used to be duplicated across
 * auth-middleware, api/current-user, and my-account.
 */
export async function getUserWithRoles(
  userId: string,
  dbOrTx: DbOrTx = db,
): Promise<AuthUser | null> {
  const [dbUser, roles, photos] = await Promise.all([
    findUserById(dbOrTx, userId),
    listRolesOfUser(dbOrTx, userId),
    getUserPhotoUrls([userId], dbOrTx, "large"),
  ]);

  if (!dbUser) return null;

  return {
    ...dbUser,
    image: photos.get(userId) ?? null,
    roles: roles.map((r) => r.role as Role),
  };
}
