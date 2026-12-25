import type { FileStore } from "@ballast-js/attachments/pg/server";
import { s3Store } from "@ballast-js/attachments/s3";
import { env } from "~/lib/env";

export { newUploadKey, variantKey } from "@ballast-js/attachments/pg/server";
export type { StoredObjectInfo } from "@ballast-js/attachments/pg/server";

/**
 * The uploads bucket, as @ballast-js/attachments' FileStore: everything that
 * touches stored files goes through this one object, so the rest of the app
 * deals in blobs (~/lib/attachments.server) and never in S3 calls or URLs.
 * Tests replace this module with an in-memory store (~/test/storage).
 */
// The S3 store is made on each use, as its client is: it's cheap, and env is
// read when it's needed rather than when this module loads.
const bucket = () =>
  s3Store({ bucket: env.AWS_S3_BUCKET, region: env.AWS_REGION });

export const fileStore: FileStore = {
  url: (key) => bucket().url(key),
  keyFromUrl: (url) => bucket().keyFromUrl(url),
  presignUpload: (file) => bucket().presignUpload(file),
  head: (key) => bucket().head(key),
  get: (key) => bucket().get(key),
  put: (object) => bucket().put(object),
  delete: (key) => bucket().delete(key),
  list: (prefix) => bucket().list(prefix),
};

/** The start of every public URL in our uploads bucket. */
export const ownBucketPrefix = (): string => fileStore.url("");
