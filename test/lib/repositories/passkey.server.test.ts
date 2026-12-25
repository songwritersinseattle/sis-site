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
import * as repo from "~/lib/repositories/passkey.server";
import { addUsers } from "./messagingFixtures";
import { passkey } from "~/lib/db/schema";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

describe("passkey repository", () => {
  it("finds a passkey of the user", async () => {
    await addUsers("ann", "bob");
    await db.insert(passkey).values({
      id: "p",
      publicKey: "key",
      userId: "ann",
      credentialID: "c",
      counter: 0,
      deviceType: "singleDevice",
      backedUp: false,
    });

    expect((await repo.findPasskeyOfUser(db, "ann"))?.id).toBe("p");
    expect(await repo.findPasskeyOfUser(db, "bob")).toBeUndefined();
  });
});
