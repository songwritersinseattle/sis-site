import type { ReadDb } from "~/lib/db";
import { blobs } from "~/lib/db/schema";

/** The storage key of every uploaded file. */
export async function listBlobKeys(db: ReadDb) {
  return db.select({ key: blobs.key }).from(blobs);
}
