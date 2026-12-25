import { randomUUID } from "crypto";
import { attachments, blobs } from "~/lib/db/schema";
import { db } from "~/test/db";
import { storeFile } from "~/test/storage";

/**
 * Inserts a blob row and returns it. The file is in the (in-memory) bucket too,
 * as if it had been uploaded, unless `stored` is false.
 */
export async function insertBlob(
  createdById: string,
  overrides: Partial<typeof blobs.$inferInsert> = {},
  { stored = true }: { stored?: boolean } = {},
) {
  const [blob] = await db
    .insert(blobs)
    .values({
      key: `uploads/${randomUUID()}.jpg`,
      filename: "photo.jpg",
      contentType: "image/jpeg",
      byteSize: 1000,
      createdById,
      ...overrides,
    })
    .returning();
  if (stored) storeFile(blob.key, blob.contentType, blob.byteSize);
  return blob;
}

/** Inserts a blob already attached to a record, and returns the attachment. */
export async function insertAttachment({
  recordType,
  recordId,
  name,
  createdById,
  position = 0,
  blob,
}: {
  recordType: string;
  recordId: string | number;
  name: string;
  createdById: string;
  position?: number;
  blob?: Partial<typeof blobs.$inferInsert>;
}) {
  const stored = await insertBlob(createdById, blob);
  const [attachment] = await db
    .insert(attachments)
    .values({
      recordType,
      recordId: String(recordId),
      name,
      blobId: stored.id,
      position,
    })
    .returning();
  return { ...attachment, blob: stored };
}
