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
import {
  deleteGrant,
  findGrantCovering,
  insertGrant,
  listGlobalGrantsOfUser,
  listGrantsAtScope,
  listGrantsCovering,
} from "~/lib/repositories/capabilityGrants.server";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

async function insertUser(id: string) {
  await db.insert(user).values({ id, name: id, email: `${id}@example.com` });
}

const manage = { userId: "host", capability: "manage_events" } as const;

describe("findGrantCovering", () => {
  it("matches a global grant whatever the scope", async () => {
    await insertUser("host");
    await insertGrant(db, { ...manage, scopeType: "global" });

    expect(await findGrantCovering(db, "host", "manage_events", {})).toEqual(
      expect.objectContaining({ scopeType: "global" }),
    );
  });

  it.each([
    ["category", "categoryId"],
    ["series", "seriesId"],
    ["event", "eventId"],
  ] as const)(
    "matches a %s grant only when that id is in the scope",
    async (scopeType, key) => {
      await insertUser("host");
      await insertGrant(db, { ...manage, scopeType, scopeId: 7 });
      const find = (scope: Parameters<typeof findGrantCovering>[3]) =>
        findGrantCovering(db, "host", "manage_events", scope);

      expect(await find({ [key]: 7 })).toBeDefined();
      expect(await find({ [key]: 8 })).toBeUndefined();
      expect(await find({ [key]: null })).toBeUndefined();
    },
  );

  it("ignores another user's grant and another capability", async () => {
    await insertUser("host");
    await insertUser("other");
    await insertGrant(db, { ...manage, scopeType: "global" });

    expect(
      await findGrantCovering(db, "other", "manage_events", {}),
    ).toBeUndefined();
    expect(
      await findGrantCovering(db, "host", "review_applications", {}),
    ).toBeUndefined();
  });
});

describe("listing grants", () => {
  async function insertThree() {
    await insertUser("host");
    await insertGrant(db, { ...manage, scopeType: "global" });
    await insertGrant(db, { ...manage, scopeType: "series", scopeId: 7 });
    await insertGrant(db, { ...manage, scopeType: "event", scopeId: 7 });
  }

  it("listGlobalGrantsOfUser returns only the global ones", async () => {
    await insertThree();

    const grants = await listGlobalGrantsOfUser(db, "host");

    expect(grants.map((grant) => grant.scopeType)).toEqual(["global"]);
  });

  it("listGrantsAtScope leaves out broader grants and includes the user", async () => {
    await insertThree();

    const grants = await listGrantsAtScope(db, "series", 7);

    expect(grants).toHaveLength(1);
    expect(grants[0].user).toEqual({
      id: "host",
      name: "host",
      email: "host@example.com",
    });
  });

  it("listGrantsCovering includes broader grants", async () => {
    await insertThree();

    const grants = await listGrantsCovering(db, "manage_events", {
      seriesId: 7,
    });

    expect(grants.map((grant) => grant.scopeType).sort()).toEqual([
      "global",
      "series",
    ]);
  });
});

describe("deleteGrant", () => {
  it("removes the grant", async () => {
    await insertUser("host");
    await insertGrant(db, { ...manage, scopeType: "series", scopeId: 7 });
    const [grant] = await listGrantsAtScope(db, "series", 7);

    await deleteGrant(db, grant.id);

    expect(await listGrantsAtScope(db, "series", 7)).toEqual([]);
  });
});
