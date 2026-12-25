import { defineSweep } from "./defineSweep";
import { purgeUnattachedBlobs } from "~/lib/attachments.server";

// The daily sweep for abandoned uploads (#499). Runs with the same full
// environment and permissions as the rest of the app (see appEnvironment and
// appPermissions in sst.config.ts), including the uploads bucket.

/**
 * How old an unattached blob has to be before it's purged: long enough that a
 * slow upload or a form left open overnight isn't cut off.
 */
export const UNATTACHED_BLOB_GRACE_MS = 24 * 60 * 60 * 1000;

/** Purges the blobs that have been unattached for longer than the grace period. */
export async function purgeStaleUploads(now: Date): Promise<number> {
  return purgeUnattachedBlobs(
    new Date(now.getTime() - UNATTACHED_BLOB_GRACE_MS),
  );
}

export const handler = defineSweep("purge-unattached-blobs", async (now) => ({
  purgedCount: await purgeStaleUploads(now),
}));
