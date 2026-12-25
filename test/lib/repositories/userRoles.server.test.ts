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
import { user } from "~/lib/db/schema";
import * as repo from "~/lib/repositories/userRoles.server";
import { addUsers } from "./messagingFixtures";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

describe("userRoles repository", () => {
  it("lists and removes roles", async () => {
    await addUsers("ann", "bob");
    await repo.insertRoles(db, [
      { userId: "ann", role: "superadmin" },
      { userId: "bob", role: "showcase_request_admin" },
    ]);

    expect(await repo.listRolesOfUser(db, "ann")).toEqual([
      { role: "superadmin" },
    ]);
    expect(await repo.listHoldersOfRole(db, "superadmin")).toMatchObject([
      { user: { id: "ann", email: "ann@example.com" } },
    ]);

    await repo.deleteRolesOfUser(db, "ann");
    expect(await repo.listRolesOfUser(db, "ann")).toEqual([]);
    expect(await repo.listRolesOfUser(db, "bob")).toHaveLength(1);
  });

  it("narrows a user query to holders of any of the roles", async () => {
    await addUsers("ann", "bob", "cat");
    await repo.insertRoles(db, [
      { userId: "ann", role: "superadmin" },
      { userId: "bob", role: "showcase_request_admin" },
    ]);

    const holders = await db
      .select({ id: user.id })
      .from(user)
      .where(repo.userHasAnyRoleCondition(db, ["superadmin"]));

    expect(holders).toEqual([{ id: "ann" }]);
  });
});
