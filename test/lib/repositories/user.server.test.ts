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
import * as repo from "~/lib/repositories/user.server";
import { addUsers } from "./messagingFixtures";
import { eq } from "drizzle-orm";
import { account, user, userRoles } from "~/lib/db/schema";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

/** ann has a way to sign in; bob is an unclaimed placeholder. */
async function seed() {
  await addUsers("ann", "bob");
  await db.insert(account).values({
    id: "a",
    accountId: "ann",
    providerId: "credential",
    userId: "ann",
  });
}

describe("user repository", () => {
  it("finds users by id, email and search pattern", async () => {
    await seed();

    expect((await repo.findUserById(db, "ann"))?.name).toBe("ann");
    expect((await repo.findUserByEmail(db, "bob@example.com"))?.id).toBe("bob");
    expect(await repo.findUserIdAndName(db, "ann")).toEqual({
      id: "ann",
      name: "ann",
    });
    expect(await repo.findUserSummary(db, "ann")).toEqual({
      id: "ann",
      name: "ann",
      email: "ann@example.com",
      image: null,
    });
    expect(await repo.searchUsersByNameOrEmail(db, "%AN%", 10)).toMatchObject([
      { id: "ann" },
    ]);
    expect(await repo.listUserBios(db, ["ann"])).toEqual([
      { id: "ann", bio: null },
    ]);
  });

  it("treats only users who can sign in as claimed and visible", async () => {
    await seed();

    expect((await repo.findProfileRow(db, "ann"))?.claimed).toBe(true);
    expect((await repo.findProfileRow(db, "bob"))?.claimed).toBe(false);
    expect(
      await repo.listVisibleUserIds(db, ["ann", "bob"], ["members"]),
    ).toEqual([{ id: "ann" }]);
    expect(await repo.listVisibleUserIds(db, ["ann"], ["public"])).toEqual([]);
    expect(
      await repo.listUserNamesWhere(db, repo.claimedUserCondition(db), {
        limit: 10,
        offset: 0,
      }),
    ).toEqual([{ id: "ann", name: "ann" }]);
  });

  it("filters, updates and deletes users", async () => {
    await seed();
    await db.insert(userRoles).values({ userId: "ann", role: "superadmin" });
    await repo.updateUser(db, "ann", { emailVerified: true, image: "x.png" });
    await repo.updateUsers(db, ["bob"], { banned: true });

    expect(
      await repo.listVerifiedUsersWithRole(db, "superadmin"),
    ).toMatchObject([{ id: "ann" }]);
    expect(await repo.listUserImages(db)).toEqual([{ image: "x.png" }]);
    expect(await repo.countUsersWhere(db, eq(user.banned, true))).toBe(1);
    expect(
      await repo.listUsersWithRolesWhere(db, eq(user.id, "ann"), [], {
        limit: 10,
        offset: 0,
      }),
    ).toMatchObject([{ id: "ann", roles: [{ role: "superadmin" }] }]);

    await repo.deleteUserById(db, "bob");
    expect(await repo.findUserById(db, "bob")).toBeUndefined();
  });
});
