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
import * as repo from "~/lib/repositories/account.server";
import { addUsers } from "./messagingFixtures";
import { account } from "~/lib/db/schema";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

describe("account repository", () => {
  it("lists one user's accounts", async () => {
    await addUsers("ann", "bob");
    await db.insert(account).values({
      id: "a",
      accountId: "ann",
      providerId: "google",
      userId: "ann",
    });

    expect(await repo.listAccountsOfUser(db, "ann")).toMatchObject([
      { providerId: "google" },
    ]);
    expect(await repo.listAccountsOfUser(db, "bob")).toEqual([]);
  });
});
