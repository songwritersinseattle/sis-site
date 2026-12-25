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
import * as repo from "~/lib/repositories/userRestrictions.server";
import { addUsers } from "./messagingFixtures";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

describe("userRestrictions repository", () => {
  it("adds and removes one kind of restriction", async () => {
    await addUsers("ann");
    for (const restriction of ["messaging", "classifieds"] as const) {
      await repo.insertRestriction(db, { userId: "ann", restriction });
    }

    await repo.deleteRestriction(db, "ann", "messaging");

    expect(await repo.findRestriction(db, "ann", "messaging")).toBeUndefined();
    expect(await repo.findRestriction(db, "ann", "classifieds")).toBeDefined();
  });
});
