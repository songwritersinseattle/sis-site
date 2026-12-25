import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { action } from "~/routes/api/banner-dismiss";
import { userContext } from "~/lib/auth-context";
import {
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  stubDbTransactions,
  db,
  insertTestUser,
} from "~/test/db";
import { bannerDismissals, banners } from "~/lib/db/schema";

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

function makeArgs(userId: string | null, bannerId: string) {
  const context = new Map();
  context.set(userContext, userId ? { id: userId } : null);
  return {
    request: new Request(`http://localhost/api/banners/${bannerId}/dismiss`, {
      method: "POST",
    }),
    params: { bannerId },
    context,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

async function insertBanner(dismissible = true) {
  const [row] = await db
    .insert(banners)
    .values({ body: "Hi", dismissible })
    .returning({ id: banners.id });
  return row.id;
}

/** Runs the action and returns the thrown Response's status, if it threw. */
async function thrownStatus(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return (error as Response).status;
  }
  return null;
}

describe("api/banner-dismiss action", () => {
  it("records a dismissal for the signed-in user", async () => {
    const userId = await insertTestUser();
    const bannerId = await insertBanner();

    await action(makeArgs(userId, String(bannerId)));

    const rows = await db.select().from(bannerDismissals);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ bannerId, userId });
  });

  it("returns 401 for an anonymous visitor", async () => {
    const bannerId = await insertBanner();
    expect(await thrownStatus(action(makeArgs(null, String(bannerId))))).toBe(
      401,
    );
  });

  it("returns 404 for a non-numeric id", async () => {
    const userId = await insertTestUser();
    expect(await thrownStatus(action(makeArgs(userId, "abc")))).toBe(404);
  });

  // These two come from a stale or doubled click on the home page, so they
  // are returned rather than thrown — a thrown response would replace the
  // whole page with the error boundary.
  it("returns 400, without throwing, for a non-dismissible banner", async () => {
    const userId = await insertTestUser();
    const bannerId = await insertBanner(false);

    const result = (await action(makeArgs(userId, String(bannerId)))) as {
      init: { status: number };
    };

    expect(result.init.status).toBe(400);
  });

  it("returns 409, without throwing, when the banner was already dismissed", async () => {
    const userId = await insertTestUser();
    const bannerId = await insertBanner();
    await action(makeArgs(userId, String(bannerId)));

    const result = (await action(makeArgs(userId, String(bannerId)))) as {
      init: { status: number };
    };

    expect(result.init.status).toBe(409);
    expect(await db.select().from(bannerDismissals)).toHaveLength(1);
  });
});
