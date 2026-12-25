import {
  vi,
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";

import {
  attachBlob,
  createDirectUpload,
  getAttachments,
} from "~/lib/attachments.server";
import { blobs } from "~/lib/db/schema";
import { insertBlob } from "~/test/attachments";
import {
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  stubDbTransactions,
  db,
  insertTestUser,
} from "~/test/db";
import type { JobProducer } from "@ballast-js/jobs";
import { withJobProducer } from "@ballast-js/jobs/testing";
import { fileStore } from "~/test/storage";

// Attaching itself is tested in @ballast-js/attachments. These check that it
// works against this app's tables, and how this app wires it.

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);
afterEach(() => vi.restoreAllMocks());

/** S3 reports what the blob declared */
const storedAs = (size: number) =>
  vi
    .spyOn(fileStore, "head")
    .mockResolvedValue({ contentType: "image/jpeg", size });

const photoOfAd = (blobId: number, actorId: string) =>
  attachBlob(
    {
      recordType: "classified_ad",
      recordId: 1,
      name: "photos",
      blobId,
      actorId,
    },
    db,
  );

describe("this app's attachments", () => {
  it("uploads, attaches and reads back a file", async () => {
    const actor = await insertTestUser();
    vi.spyOn(fileStore, "presignUpload").mockResolvedValue(
      "https://signed.example/put",
    );
    const upload = await createDirectUpload(
      {
        filename: "bass.jpg",
        contentType: "image/jpeg",
        byteSize: 1000,
        createdById: actor,
      },
      db,
    );
    if ("error" in upload) throw new Error(upload.error);
    storedAs(1000);

    expect(await photoOfAd(upload.blobId, actor)).toHaveProperty("attachment");

    const [blob] = await db.select().from(blobs);
    const read = await getAttachments("classified_ad", [1], "photos", db);
    expect(read.get("1")).toMatchObject([{ url: fileStore.url(blob.key) }]);
  });

  it("queues the variants job when a file with variants is attached", async () => {
    const actor = await insertTestUser();
    const blob = await insertBlob(actor);
    storedAs(1000);
    const perform = vi.fn<JobProducer["perform"]>(async () => {});

    await withJobProducer({ perform }, () => photoOfAd(blob.id, actor));

    expect(perform).toHaveBeenCalledWith(
      expect.objectContaining({
        jobName: "generateBlobVariants",
        payload: { blobId: blob.id },
      }),
    );
  });
});
