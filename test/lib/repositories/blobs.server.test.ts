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
import * as repo from "~/lib/repositories/blobs.server";
import { insertBlob } from "~/test/attachments";
import { user } from "~/lib/db/schema";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

describe("blobs repository", () => {
  it("lists every blob's key", async () => {
    await db.insert(user).values({ id: "ann", name: "ann", email: "a@x.com" });
    const blob = await insertBlob("ann", {}, { stored: false });

    expect(await repo.listBlobKeys(db)).toEqual([{ key: blob.key }]);
  });
});
