import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { loader } from "~/routes/my-account/announcements";
import { userContext } from "~/lib/auth-context";
import { readDbContext } from "~/lib/db-context";
import { dismissBanner } from "~/lib/banners.server";
import { banners } from "~/lib/db/schema";
import {
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  db,
  insertTestUser,
} from "~/test/db";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
// The migration seeds the two original home page banners; start from an
// empty table (rolled back with the test's savepoint).
beforeEach(async () => {
  await db.delete(banners);
});
afterEach(rollbackDb);

function makeArgs(userId: string) {
  const context = new Map();
  context.set(userContext, { id: userId });
  context.set(readDbContext, db);
  return {
    request: new Request("http://localhost/my-account/announcements"),
    params: {},
    context,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

describe("my-account/announcements loader", () => {
  it("returns the signed-in member's history, including what they dismissed", async () => {
    const userId = await insertTestUser();
    const [kept] = await db
      .insert(banners)
      .values({ body: "Kept", startsAt: new Date("2026-02-01T00:00:00Z") })
      .returning({ id: banners.id });
    const [gone] = await db
      .insert(banners)
      .values({ body: "Gone", startsAt: new Date("2026-01-01T00:00:00Z") })
      .returning({ id: banners.id });
    await dismissBanner(userId, gone.id, db);

    const { announcements } = await loader(makeArgs(userId));

    expect(
      announcements.map((a) => [a.id, a.showing, a.dismissedAt !== null]),
    ).toEqual([
      [kept.id, true, false],
      [gone.id, false, true],
    ]);
  });
});
