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
import { getUserWithRoles } from "~/lib/auth-user.server";
import {
  user as userTable,
  userRoles as userRolesTable,
} from "~/lib/db/authSchema";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

describe("getUserWithRoles", () => {
  it("returns null when the user doesn't exist", async () => {
    const result = await getUserWithRoles("nonexistent");
    expect(result).toBeNull();
  });

  it("returns the user row with an empty roles array when they have no roles", async () => {
    await db.insert(userTable).values({
      id: "u1",
      name: "Alice",
      email: "alice@example.com",
    });

    const result = await getUserWithRoles("u1");

    expect(result).toMatchObject({
      id: "u1",
      name: "Alice",
      email: "alice@example.com",
      image: null,
      roles: [],
    });
  });

  it("includes all of the user's roles", async () => {
    await db.insert(userTable).values({
      id: "u1",
      name: "Alice",
      email: "alice@example.com",
    });
    await db.insert(userRolesTable).values([
      { userId: "u1", role: "superadmin" },
      { userId: "u1", role: "showcase_request_admin" },
    ]);

    const result = await getUserWithRoles("u1");

    expect(result?.roles).toEqual(
      expect.arrayContaining(["superadmin", "showcase_request_admin"]),
    );
    expect(result?.roles).toHaveLength(2);
  });
});
