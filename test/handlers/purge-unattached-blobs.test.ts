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
  stubDbTransactions,
  db,
  insertTestUser,
} from "~/test/db";
import { insertBlob } from "~/test/attachments";

import { blobs } from "~/lib/db/schema";
import {
  UNATTACHED_BLOB_GRACE_MS,
  purgeStaleUploads,
} from "~/handlers/purge-unattached-blobs";

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

describe("purgeStaleUploads", () => {
  const now = new Date("2026-06-10T12:00:00Z");

  it("leaves an upload alone until it has been unattached for a day", async () => {
    const actor = await insertTestUser();
    const justInside = await insertBlob(actor, {
      createdAt: new Date(now.getTime() - UNATTACHED_BLOB_GRACE_MS + 60_000),
    });
    const justOutside = await insertBlob(actor, {
      createdAt: new Date(now.getTime() - UNATTACHED_BLOB_GRACE_MS - 60_000),
    });

    expect(await purgeStaleUploads(now)).toBe(1);

    expect((await db.select().from(blobs)).map((b) => b.id)).toEqual([
      justInside.id,
    ]);
    expect(justOutside.id).not.toBe(justInside.id);
  });
});
