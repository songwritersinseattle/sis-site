import {
  describe,
  it,
  expect,
  vi,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { setupDb, teardownDb, resetDb, rollbackDb } from "~/test/db";

vi.mock("~/lib/auth.server", () => ({ auth: { api: {} } }));
vi.mock("~/lib/auth-user.server", () => ({
  getUserWithRoles: vi.fn<() => null>(),
}));
// The route modules pull in a lot (db, forms); only their `middleware` matters.
vi.mock("react-router", () => ({
  createContext: () => ({}),
  Outlet: () => null,
  Link: () => null,
  redirect: () => new Response(null, { status: 302 }),
}));

import { userContext } from "~/lib/auth-context";
import { middleware as usersGate } from "~/routes/admin/users-layout";
import { middleware as seriesGate } from "~/routes/admin/series-layout";
import { middleware as eventsGate } from "~/routes/admin/events-layout";
import { middleware as bannersGate } from "~/routes/admin/banners-layout";
import { middleware as couponsGate } from "~/routes/admin/coupons-layout";
import { middleware as pagesGate } from "~/routes/admin/pages-layout";
import { middleware as postsGate } from "~/routes/admin/posts-layout";
import { middleware as termsGate } from "~/routes/admin/terms-layout";
import { middleware as navigationGate } from "~/routes/admin/navigation-layout";
import { middleware as eventCategoriesGate } from "~/routes/admin/event-categories-layout";
import { middleware as classifiedCategoriesGate } from "~/routes/admin/classified-categories-layout";

type Gate = typeof usersGate;

function run(gate: Gate, user: { id: string; roles: string[] } | null) {
  const store = new Map<unknown, unknown>([[userContext, user]]);
  const context = {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    get: (key: unknown): any => store.get(key),
    set: (key: unknown, value: unknown) => store.set(key, value),
  };
  const request = new Request("http://localhost/admin/users");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const args: any = { request, context, url: new URL(request.url) };
  return gate[0](args, () => Promise.resolve(new Response()));
}

const ALL_ROLES = ["superadmin", "showcase_request_admin", "banner_admin"];

// Which roles each layout lets through. The rest must get a 403, even though
// every one of these roles can enter /admin itself.
const GATES: [string, Gate, string[]][] = [
  ["users", usersGate, ["superadmin"]],
  ["series", seriesGate, ["superadmin", "showcase_request_admin"]],
  ["events", eventsGate, ["superadmin", "showcase_request_admin"]],
  ["banners", bannersGate, ["superadmin", "banner_admin"]],
  ["coupons", couponsGate, ["superadmin"]],
  ["pages", pagesGate, ["superadmin"]],
  ["posts", postsGate, ["superadmin"]],
  ["terms", termsGate, ["superadmin"]],
  ["navigation", navigationGate, ["superadmin"]],
  ["event categories", eventCategoriesGate, ["superadmin"]],
  ["classified categories", classifiedCategoriesGate, ["superadmin"]],
];

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

describe.each(GATES)("the admin %s layout gate", (_name, gate, allowed) => {
  it("lets the right roles through and turns the rest away", async () => {
    const outcomes = await Promise.all(
      ALL_ROLES.map(async (role) => [
        role,
        (await run(gate, { id: "u1", roles: [role] }))?.status,
      ]),
    );

    expect(Object.fromEntries(outcomes)).toEqual(
      Object.fromEntries(
        ALL_ROLES.map((role) => [
          role,
          allowed.includes(role) ? undefined : 403,
        ]),
      ),
    );
  });

  it("sends an anonymous visitor to log in", async () => {
    expect((await run(gate, null))?.status).toBe(302);
  });
});
