import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";
import * as repo from "~/lib/repositories/blobVariants.server";
import { insertBlob } from "~/test/attachments";
import { blobVariants, user } from "~/lib/db/schema";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

describe("blobVariants repository", () => {
  it("lists every variant's key", async () => {
    await db.insert(user).values({ id: "ann", name: "ann", email: "a@x.com" });
    const blob = await insertBlob("ann", {}, { stored: false });
    await db.insert(blobVariants).values({
      blobId: blob.id,
      name: "thumb",
      key: "variants/thumb.jpg",
      contentType: "image/jpeg",
      byteSize: 10,
      width: 1,
      height: 1,
    });

    expect(await repo.listVariantKeys(db)).toEqual([
      { key: "variants/thumb.jpg" },
    ]);
  });
});
