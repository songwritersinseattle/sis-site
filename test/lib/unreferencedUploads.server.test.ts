import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import {
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  db,
  insertTestUser,
} from "~/test/db";
import { insertAttachment } from "~/test/attachments";

import { blobVariants, user } from "~/lib/db/schema";
import { findUnreferencedUploads } from "~/lib/unreferencedUploads.server";
import { fileStore, storeFile } from "~/test/storage";
import { eq } from "drizzle-orm";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

const DAY = 86_400_000;
const now = new Date("2026-06-10T12:00:00Z");
const olderThan = new Date(now.getTime() - 7 * DAY);
const old = new Date(now.getTime() - 30 * DAY);
const recent = new Date(now.getTime() - DAY);

describe("findUnreferencedUploads", () => {
  it("finds old files nothing refers to, and skips blobs, variants, a leftover user.image and recent files", async () => {
    const userId = await insertTestUser();
    const photo = await insertAttachment({
      recordType: "user",
      recordId: userId,
      name: "photo",
      createdById: userId,
      blob: { key: "uploads/blob.jpg" },
    });
    await db.insert(blobVariants).values({
      blobId: photo.blob.id,
      name: "thumb",
      key: "variants/blob/thumb.webp",
      contentType: "image/webp",
      byteSize: 1,
      width: 1,
      height: 1,
    });
    // Not adopted yet: only user.image points at it.
    await db
      .update(user)
      .set({ image: fileStore.url("avatars/not-adopted.jpg") })
      .where(eq(user.id, userId));

    for (const [key, lastModified] of [
      ["uploads/blob.jpg", old],
      ["uploads/orphan.jpg", old],
      ["uploads/in-flight.jpg", recent],
      ["avatars/not-adopted.jpg", old],
      ["avatars/orphan.png", old],
    ] as const) {
      storeFile(key, "image/jpeg", 1, lastModified);
    }

    expect((await findUnreferencedUploads({ olderThan })).sort()).toEqual([
      "avatars/orphan.png",
      "uploads/orphan.jpg",
    ]);
  });
});
