import { withPgAdvisoryLock } from "@ballast-js/database";
import { db, type DbOrTx } from "~/lib/db";
import type { ReadDb } from "~/lib/db-context";
import {
  profileLinksCodec,
  profileLinksErrorMessage,
  type ProfileLink,
} from "~/lib/profileLinks";
import {
  deleteLinksOfUser,
  insertLinks,
  listLinksOfUser,
} from "~/lib/repositories/profileLinks.server";

/** A member's profile links, in the order they arranged them. */
export function getProfileLinks(
  userId: string,
  dbOrTx: ReadDb = db,
): Promise<ProfileLink[]> {
  return listLinksOfUser(dbOrTx, userId);
}

/** Replaces a member's profile links with exactly `links`, in that order. */
export async function setProfileLinks(
  userId: string,
  links: ProfileLink[],
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await withPgAdvisoryLock(dbOrTx, `profile_links:${userId}`, async (tx) => {
    await deleteLinksOfUser(tx, userId);
    if (links.length > 0) {
      await insertLinks(
        tx,
        links.map((link, sortOrder) => ({ ...link, userId, sortOrder })),
      );
    }
  });
}

/**
 * The profile links editor's action (see ProfileLinksForm), shared by every
 * page that shows it. Returns null if `actionType` isn't it, so the route's
 * own switch can carry on. `userId` is whose links they are.
 */
export async function profileLinksAction(
  actionType: string,
  formData: FormData,
  userId: string,
): Promise<{ ok: true } | { ok: false; error: string } | null> {
  if (actionType !== "updateProfileLinks") return null;

  const parsed = profileLinksCodec.safeDecode(
    String(formData.get("links") ?? ""),
  );
  if (!parsed.success) {
    return { ok: false, error: profileLinksErrorMessage(parsed.error) };
  }
  await setProfileLinks(userId, parsed.data);
  return { ok: true };
}
