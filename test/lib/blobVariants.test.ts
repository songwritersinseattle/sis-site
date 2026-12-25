import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import {
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  stubDbTransactions,
  db,
  insertTestUser,
} from "~/test/db";
import { insertAttachment } from "~/test/attachments";
import { mockSendMail } from "~/test/mailTransport";

import { blobVariants } from "~/lib/db/schema";
// Importing it defines the job that makes the variants
import "~/lib/attachments.server";
import { jobs } from "~/jobs/defineJob";
import { fileStore } from "~/test/storage";

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);
// The job itself is tested in @ballast-js/attachments. These are the sizes this
// app's definitions ask for.

/** Runs the job as the jobs consumer does */
const generateVariants = (blobId: number) =>
  jobs.dispatchJob(
    "generateBlobVariants",
    { blobId },
    { db, mailTransport: { sendMail: mockSendMail() }, listmonk: null },
  );

const banner = {
  card: ["image/webp", 640, 320],
  large: ["image/webp", 1600, 800],
  email: ["image/jpeg", 1200, 600],
};

describe("this app's image variants", () => {
  it.each([
    [
      "classified_ad",
      "photos",
      {
        thumb: ["image/webp", 240, 240],
        large: ["image/webp", 1600, 800],
      },
    ],
    ["event", "banner", banner],
    ["event_series", "banner", banner],
    ["cms_library", "images", { large: ["image/webp", 1600, 800] }],
    [
      "user",
      "photo",
      {
        thumb: ["image/webp", 128, 128],
        large: ["image/webp", 256, 256],
      },
    ],
  ])("makes them for a %s's %s", async (recordType, name, expected) => {
    const userId = await insertTestUser();
    const { blob } = await insertAttachment({
      recordType,
      recordId: 1,
      name,
      createdById: userId,
      blob: { key: "uploads/abc123.jpg" },
    });
    const body = await sharp({
      create: {
        width: 2000,
        height: 1000,
        channels: 3,
        background: "#cc3333",
      },
    })
      .jpeg()
      .toBuffer();
    fileStore.objects.set(blob.key, {
      body,
      contentType: "image/jpeg",
      lastModified: new Date(),
    });

    await generateVariants(blob.id);

    const made = await db
      .select()
      .from(blobVariants)
      .where(eq(blobVariants.blobId, blob.id));
    expect(
      Object.fromEntries(
        made.map((v) => [v.name, [v.contentType, v.width, v.height]]),
      ),
    ).toEqual(expected);
  });
});
