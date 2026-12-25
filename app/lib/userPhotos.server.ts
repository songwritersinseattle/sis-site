import { db } from "~/lib/db";
import type { ReadDb } from "~/lib/db-context";
import { getAttachmentUrls } from "~/lib/attachments.server";

/**
 * A member's profile photo lives only in their `user.photo` attachment. (The
 * `user.image` column is better-auth's and holds nothing we read.) Anything
 * that shows photos loads them here, for the whole list at once: two queries
 * (the photos and their variants) however many members there are.
 */

type PhotoSize = "thumb" | "large";

/**
 * The photo URL of each member that has one, by user id, at the size of a
 * variant of the photo (see ATTACHMENT_DEFINITIONS): `thumb` for avatars in
 * lists and threads, `large` for hosts and profiles. A variant that hasn't
 * been generated yet shows the original.
 */
export async function getUserPhotoUrls(
  userIds: string[],
  dbOrTx: ReadDb = db,
  size: PhotoSize = "thumb",
): Promise<Map<string, string>> {
  return getAttachmentUrls(
    "user",
    [...new Set(userIds)],
    "photo",
    dbOrTx,
    size,
  );
}

/** `rows` with an `image` (their photo's URL, or null) added to each. */
export async function withUserPhotos<T extends { id: string }>(
  rows: T[],
  dbOrTx: ReadDb = db,
  size: PhotoSize = "thumb",
): Promise<(T & { image: string | null })[]> {
  const photos = await getUserPhotoUrls(
    rows.map((row) => row.id),
    dbOrTx,
    size,
  );
  return rows.map((row) => ({ ...row, image: photos.get(row.id) ?? null }));
}
