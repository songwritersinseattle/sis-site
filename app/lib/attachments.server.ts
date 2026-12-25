import { createPgAttachments } from "@ballast-js/attachments/pg/server";
import { db } from "~/lib/db";
import { attachments, blobVariants, blobs } from "~/lib/db/schema";
import { jobs } from "~/jobs/defineJob";
import { ATTACHMENT_DEFINITIONS } from "~/lib/attachments";
import { fileStore } from "~/lib/storage.server";
import { processClaimed } from "~/lib/workClaims.server";

/**
 * Files attached to records, in the style of ActiveStorage: see the blobs and
 * attachments tables in the schema, and ATTACHMENT_DEFINITIONS for what each
 * kind of record accepts. The mechanism is @ballast-js/attachments (its README
 * has the flow: createDirectUpload, attachBlob, getAttachments,
 * removeAttachment); this binds it to this app's database, bucket and jobs.
 */
export const {
  createDirectUpload,
  attachBlob,
  attachStoredObject,
  getAttachments,
  getAttachmentUrls,
  removeAttachment,
  purgeAttachments,
  detachAttachments,
  purgeUnattachedBlobs,
  reorderAttachments,
} = createPgAttachments<string>({
  db,
  tables: { blobs, attachments, blobVariants },
  definitions: ATTACHMENT_DEFINITIONS,
  store: fileStore,
  // Attaching queues the generateBlobVariants job, which strips the original's
  // metadata (a phone's GPS location included) and makes the variants. The
  // original is shown until they exist. The jobs consumer imports this module
  // (see images() in ballast.config.ts), and only it has sharp installed.
  variants: { queue: jobs, claims: { processClaimed } },
});

export {
  AttachmentsChangedError,
  type AttachResult,
  type Attachment,
} from "@ballast-js/attachments/pg/server";
