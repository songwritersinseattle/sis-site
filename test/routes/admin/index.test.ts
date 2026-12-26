import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { setupDb, teardownDb, resetDb, rollbackDb } from "~/test/db";
import { loader } from "~/routes/admin/index";
import { userContext } from "~/lib/auth-context";

function run(roles: string[]) {
  const context = new Map();
  context.set(userContext, { id: "u1", roles });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return loader({
    request: new Request("http://localhost/admin"),
    params: {},
    context,
  } as any);
}

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

describe("admin index redirect", () => {
  it("sends superadmins to users", async () => {
    expect((await run(["superadmin"])).headers.get("Location")).toBe(
      "/admin/users",
    );
  });

  it("sends series admins to series", async () => {
    expect(
      (await run(["showcase_request_admin"])).headers.get("Location"),
    ).toBe("/admin/events/series");
  });

  it("sends banner admins to banners, not a page they can't open", async () => {
    expect((await run(["banner_admin"])).headers.get("Location")).toBe(
      "/admin/cms/banners",
    );
  });
});
