import {
  IMAGE_CONTENT_TYPES,
  attachmentDefinition as findAttachmentDefinition,
  defineAttachments,
  maxUploadBytes,
  uploadContentTypes,
} from "@ballast-js/attachments";

// What each kind of record can have attached to it. Kept out of the .server
// modules so the pages that upload can show the same limits the server
// enforces (the server is what actually enforces them). The mechanism is
// @ballast-js/attachments; this file is this app's say in what it accepts.

export {
  IMAGE_CONTENT_TYPES,
  describeBytes,
  describeContentTypes,
  variantUrl,
  type ImageVariantSpec,
} from "@ballast-js/attachments";

/**
 * Add a record type or an attachment name here to let it take uploads. A
 * `many` attachment keeps up to `max` files in order; a single one is
 * replaced by the next upload.
 */
export const ATTACHMENT_DEFINITIONS = defineAttachments({
  classified_ad: {
    photos: {
      many: true,
      max: 4,
      contentTypes: IMAGE_CONTENT_TYPES,
      maxBytes: 5 * 1024 * 1024,
      variants: {
        // The listing card and the editor's tiles.
        thumb: { width: 240, height: 240, fit: "cover" },
        // The ad page and the messaging pages.
        large: { width: 1600, fit: "inside" },
      },
    },
  },
  // An event's own banner; it overrides its series' one (see
  // ~/lib/events/banners.server).
  event: {
    banner: {
      many: false,
      contentTypes: IMAGE_CONTENT_TYPES,
      maxBytes: 5 * 1024 * 1024,
      variants: {
        // Cards and list rows.
        card: { width: 640, fit: "inside" },
        // The event and series pages (full width, up to 2x).
        large: { width: 1600, fit: "inside" },
        email: { width: 1200, fit: "inside", format: "jpeg" },
      },
    },
  },
  event_series: {
    banner: {
      many: false,
      contentTypes: IMAGE_CONTENT_TYPES,
      maxBytes: 5 * 1024 * 1024,
      variants: {
        // Cards and list rows.
        card: { width: 640, fit: "inside" },
        // The event and series pages (full width, up to 2x).
        large: { width: 1600, fit: "inside" },
        email: { width: 1200, fit: "inside", format: "jpeg" },
      },
    },
  },
  // Images uploaded from the page and post editors. One library for the whole
  // site, not per page: bodies link to images by URL, pages share them, and old
  // revisions still point at them, so deleting a page must not delete any.
  cms_library: {
    images: {
      many: true,
      max: 10_000,
      contentTypes: IMAGE_CONTENT_TYPES,
      maxBytes: 5 * 1024 * 1024,
      // Attaching only queues the job that strips EXIF (a phone's GPS
      // location) from the original when there is a variant to make.
      variants: { large: { width: 1600, fit: "inside" } },
    },
    // Whatever else pages link to, uploaded from the page and post editors by
    // /api/content-files (/api/direct-uploads refuses them), and what was
    // moved out of `public/` (#748).
    files: {
      many: true,
      max: 10_000,
      contentTypes: "any",
      maxBytes: 100 * 1024 * 1024,
    },
  },
  // A member's profile photo (see ~/lib/users.server's getUserPhotoUrls). The
  // `user.image` column is better-auth's and isn't read.
  user: {
    photo: {
      many: false,
      contentTypes: IMAGE_CONTENT_TYPES,
      maxBytes: 5 * 1024 * 1024,
      variants: {
        // Avatars in lists and threads (up to 64px across, at 2x).
        thumb: { width: 128, height: 128, fit: "cover" },
        // Hosts and profiles (up to 128px across, at 2x).
        large: { width: 256, height: 256, fit: "cover" },
      },
    },
  },
});

/**
 * What a browser may send through /api/direct-uploads: images only, however
 * much more the server itself may store.
 */
export const DIRECT_UPLOAD_MAX_BYTES = 5 * 1024 * 1024;

/** The one record every CMS file that isn't an image is attached to. */
export const CMS_FILE_LIBRARY = {
  recordType: "cms_library",
  recordId: "site",
  name: "files",
} as const;

/** The one record every CMS image is attached to. */
export const CMS_IMAGE_LIBRARY = {
  recordType: "cms_library",
  recordId: "site",
  name: "images",
} as const;

export type AttachmentRecordType = keyof typeof ATTACHMENT_DEFINITIONS;

export function attachmentDefinition(recordType: string, name: string) {
  return findAttachmentDefinition(ATTACHMENT_DEFINITIONS, recordType, name);
}

/** The largest file any attachment accepts; a direct upload can't be bigger. */
export const MAX_UPLOAD_BYTES = maxUploadBytes(ATTACHMENT_DEFINITIONS);

/** Every content type some attachment accepts. */
export const UPLOAD_CONTENT_TYPES: readonly string[] = uploadContentTypes(
  ATTACHMENT_DEFINITIONS,
);
