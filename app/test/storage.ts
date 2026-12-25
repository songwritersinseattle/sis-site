import { memoryStore } from "@ballast-js/attachments/testing";

export { newUploadKey, variantKey } from "@ballast-js/attachments/pg/server";
export type { StoredObjectInfo } from "@ballast-js/attachments/pg/server";

/**
 * Stands in for ~/lib/storage.server in tests (aliased in vitest.config.ts): the
 * uploads bucket is kept in memory, and emptied before each test (see
 * vitest.setup.ts). Its URLs look like the real bucket's.
 */
export const fileStore = memoryStore(
  "https://test-bucket.s3.us-east-1.amazonaws.com/",
);

export const ownBucketPrefix = (): string => fileStore.url("");

/**
 * The browser's PUT: puts a file of this size and type in the bucket at `key`
 * (replacing any there), last modified at `lastModified`.
 */
export const storeFile = (
  key: string,
  contentType = "image/jpeg",
  size = 1000,
  lastModified = new Date(),
) => {
  fileStore.upload(key, { contentType, size });
  fileStore.objects.get(key)!.lastModified = lastModified;
};

export const resetStorage = () => fileStore.objects.clear();
