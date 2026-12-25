import { db, type DbOrTx } from "~/lib/db";
import { fileStore } from "~/lib/storage.server";
import { listBlobKeys } from "~/lib/repositories/blobs.server";
import { listVariantKeys } from "~/lib/repositories/blobVariants.server";
import { listUserImages } from "~/lib/repositories/user.server";

/**
 * Files in the uploads bucket that nothing refers to: uploads from the older
 * presign path (before profile photos and banners moved onto attachments)
 * that were never saved to a record, which a blob row never existed for, so
 * purgeUnattachedBlobs can't see them (#499).
 *
 * A file counts as referenced if a blob or a variant has its key, or if
 * `user.image` (better-auth's column, unread, and cleared once a photo is
 * adopted) still points at it, so nothing not yet adopted is lost. Only files
 * older than `olderThan` are considered, so an upload in flight is safe.
 *
 * Meant to be run by hand, as scripts/purge-unreferenced-uploads.ts does (a
 * dry run unless told otherwise), rather than on a schedule: nothing new can
 * arrive in this state, so it's a one-time cleanup.
 */
export async function findUnreferencedUploads(
  {
    olderThan,
    prefixes = ["uploads/", "avatars/"],
  }: {
    olderThan: Date;
    prefixes?: string[];
  },
  dbOrTx: DbOrTx = db,
): Promise<string[]> {
  const referenced = new Set<string>();
  const addUrls = (urls: (string | null)[]) => {
    for (const url of urls) {
      const key = url ? fileStore.keyFromUrl(url) : null;
      if (key) referenced.add(key);
    }
  };

  for (const row of await listBlobKeys(dbOrTx)) {
    referenced.add(row.key);
  }
  for (const row of await listVariantKeys(dbOrTx)) {
    referenced.add(row.key);
  }
  addUrls((await listUserImages(dbOrTx)).map((row) => row.image));

  const unreferenced: string[] = [];
  for (const prefix of prefixes) {
    for (const { key, lastModified } of await fileStore.list(prefix)) {
      if (lastModified < olderThan && !referenced.has(key)) {
        unreferenced.push(key);
      }
    }
  }
  return unreferenced;
}
