import type { ReadDb } from "~/lib/db";
import { blobVariants } from "~/lib/db/schema";

/** The storage key of every image variant. */
export async function listVariantKeys(db: ReadDb) {
  return db.select({ key: blobVariants.key }).from(blobVariants);
}
