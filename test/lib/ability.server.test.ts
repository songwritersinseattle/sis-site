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
import { capabilityGrants, user as userTable } from "~/lib/db/schema";
import { abilityContext, userContext } from "~/lib/auth-context";
import {
  assertCanAll,
  assertCanOne,
  buildAbility,
  getAbility,
} from "~/lib/ability.server";
import { defineAbilitiesFor } from "~/lib/abilities";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

function makeContext(user: { id: string; roles: string[] } | null) {
  const store = new Map<unknown, unknown>([[userContext, user]]);
  return {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    get: (key: any): any => store.get(key) ?? null,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    set: (key: any, value: any) => {
      store.set(key, value);
    },
  };
}

describe("buildAbility", () => {
  it("builds the same rules as defineAbilitiesFor", async () => {
    const user = { id: "u1", roles: ["superadmin"] };
    expect((await buildAbility(user)).rules).toEqual(
      defineAbilitiesFor(user).rules,
    );
  });
});

describe("getAbility", () => {
  it("builds the ability from the request's user", async () => {
    const ability = await getAbility(
      makeContext({ id: "u1", roles: ["superadmin"] }),
    );
    expect(ability.canAll("update", "Page")).toBe(true);
  });

  it("gives an empty ability to an anonymous request", async () => {
    const ability = await getAbility(makeContext(null));
    expect(ability.canAll("read", "Page")).toBe(false);
  });

  it("builds once per request and shares it", async () => {
    const context = makeContext({ id: "u1", roles: ["superadmin"] });
    const first = getAbility(context);
    const second = getAbility(context);
    expect(second).toBe(first);
    expect(context.get(abilityContext)).toBe(first);
  });

  it("does not share an ability between requests", async () => {
    const admin = await getAbility(
      makeContext({ id: "u1", roles: ["superadmin"] }),
    );
    const other = await getAbility(makeContext({ id: "u1", roles: [] }));
    expect(admin.canAll("read", "Page")).toBe(true);
    expect(other.canAll("read", "Page")).toBe(false);
  });
});

describe("assertCanAll", () => {
  it("returns when the ability allows it", () => {
    const ability = defineAbilitiesFor({ roles: ["superadmin"] });
    expect(() => assertCanAll(ability, "publish", "Post")).not.toThrow();
  });

  it("throws a 403 response when it does not", () => {
    const ability = defineAbilitiesFor({ roles: [] });
    let thrown: unknown;
    try {
      assertCanAll(ability, "publish", "Post");
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(Response);
    expect((thrown as Response).status).toBe(403);
  });
});

describe("assertCanOne", () => {
  it("returns when the ability allows it for that record", () => {
    const ability = defineAbilitiesFor({ roles: ["superadmin"] });
    expect(() =>
      assertCanOne(ability, "update", "Post", { id: 1 }),
    ).not.toThrow();
  });

  it("throws a 403 response when it does not", () => {
    const ability = defineAbilitiesFor({ roles: [] });
    let thrown: unknown;
    try {
      assertCanOne(ability, "update", "Post", { id: 1 });
    } catch (error) {
      thrown = error;
    }
    expect((thrown as Response).status).toBe(403);
  });
});

describe("buildAbility and site-wide capability grants", () => {
  async function userWithGrant(
    capability: "manage_events" | "review_applications",
    scopeType: "global" | "event",
    scopeId: number | null,
  ) {
    await db
      .insert(userTable)
      .values({ id: "u1", name: "U", email: "u1@example.com" });
    await db
      .insert(capabilityGrants)
      .values({ userId: "u1", capability, scopeType, scopeId });
    return { id: "u1", roles: [] as string[] };
  }

  it("gives someone with no grants only what their roles give them", async () => {
    const member = { id: "u1", roles: [] as string[] };
    expect((await buildAbility(member)).rules).toEqual(
      defineAbilitiesFor(member).rules,
    );
  });

  it("lets a site-wide manage_events grant into the series and events admin", async () => {
    const holder = await userWithGrant("manage_events", "global", null);
    const ability = await buildAbility(holder);

    expect(ability.canAll("manage", "EventSeries")).toBe(true);
    expect(ability.canAll("manage", "Event")).toBe(true);
    // Only what the grant says: not the rest of the admin.
    expect(ability.canAll("manage", "User")).toBe(false);
    expect(ability.canAll("access", "Admin")).toBe(false);
    expect(ability.canAll("review", "RegistrationRequest")).toBe(false);
  });

  it("lets a site-wide review_applications grant review, and nothing else", async () => {
    const holder = await userWithGrant("review_applications", "global", null);
    const ability = await buildAbility(holder);

    expect(ability.canAll("review", "RegistrationRequest")).toBe(true);
    expect(ability.canAll("manage", "EventSeries")).toBe(false);
  });

  it("ignores a grant scoped to one event, which is built per event", async () => {
    const holder = await userWithGrant("manage_events", "event", 123);
    expect((await buildAbility(holder)).canAny("manage", "Event")).toBe(false);
  });
});
