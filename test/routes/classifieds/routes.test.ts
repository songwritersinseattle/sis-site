import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import {
  action as newAction,
  loader as newLoader,
} from "~/routes/classifieds/new";
import {
  action as editAction,
  loader as editLoader,
} from "~/routes/classifieds/edit";
import { readDbContext } from "~/lib/db-context";
import { userContext } from "~/lib/auth-context";
import { classifiedAds, classifiedCategories } from "~/lib/db/schema";
import { restrictUser } from "~/lib/userRestrictions.server";
import {
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  stubDbTransactions,
  db,
  insertTestUser,
} from "~/test/db";

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

function makeArgs(
  viewerId: string,
  params: Record<string, string>,
  fields?: Record<string, string>,
  roles?: string[],
) {
  const context = new Map();
  context.set(readDbContext, db);
  context.set(userContext, { id: viewerId, roles });
  return {
    request: new Request("http://localhost/classifieds", {
      method: fields ? "POST" : "GET",
      body: fields ? new URLSearchParams(fields) : undefined,
    }),
    params,
    context,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

async function insertCategory(name = "Gear", sortOrder = 0) {
  const [row] = await db
    .insert(classifiedCategories)
    .values({ name, sortOrder })
    .returning({ id: classifiedCategories.id });
  return row.id;
}

async function insertAd(posterId: string, categoryId: number) {
  const [row] = await db
    .insert(classifiedAds)
    .values({ posterId, categoryId, title: "Guitar", description: "Wanted" })
    .returning({ id: classifiedAds.id });
  return row.id;
}

describe("classifieds/new", () => {
  it("loads the categories in order", async () => {
    const userId = await insertTestUser();
    await insertCategory("B", 1);
    await insertCategory("A", 0);
    const { categories } = await newLoader(makeArgs(userId, {}));
    expect(categories.map((c) => c.name)).toEqual(["A", "B"]);
  });

  it("creates an ad and redirects to its edit page", async () => {
    const userId = await insertTestUser();
    const categoryId = await insertCategory();
    const response = (await newAction(
      makeArgs(
        userId,
        {},
        {
          _action: "createAd",
          title: "  Wanted: bass ",
          description: "Looking for a **bass**.",
          categoryId: String(categoryId),
        },
      ),
    )) as Response;

    const [row] = await db.select().from(classifiedAds);
    expect(response.headers.get("Location")).toBe(
      `/classifieds/${row.id}/edit`,
    );
    expect(row).toMatchObject({
      posterId: userId,
      categoryId,
      title: "Wanted: bass",
      description: "Looking for a **bass**.",
      status: "open",
    });
  });

  it.each([
    [{ title: " " }, "Title is required"],
    [{ title: "x".repeat(121) }, "Title must be 120 characters or fewer"],
    [{ description: " " }, "Description is required"],
    [{ categoryId: "" }, "Choose a category"],
    [{ categoryId: "999999" }, "That category no longer exists"],
  ])("rejects %j", async (override, message) => {
    const userId = await insertTestUser();
    const categoryId = await insertCategory();
    const result = (await newAction(
      makeArgs(
        userId,
        {},
        {
          _action: "createAd",
          title: "Title",
          description: "Desc",
          categoryId: String(categoryId),
          ...override,
        },
      ),
    )) as { formState: { errors: string[] } };
    expect(result.formState.errors).toEqual([message]);
    expect(await db.select().from(classifiedAds)).toEqual([]);
  });

  it("rejects an unknown action", async () => {
    const userId = await insertTestUser();
    await expect(
      newAction(makeArgs(userId, {}, { _action: "nope" })),
    ).rejects.toMatchObject({ status: 400 });
  });
});

describe("classifieds/edit", () => {
  it("loads the poster's own ad", async () => {
    const userId = await insertTestUser();
    const categoryId = await insertCategory();
    const adId = await insertAd(userId, categoryId);
    const data = await editLoader(makeArgs(userId, { adId: String(adId) }));
    expect(data.status).toBe("open");
    expect(data.expiresAt).toBeInstanceOf(Date);
    expect(data.initialValues).toEqual({
      title: "Guitar",
      description: "Wanted",
      categoryId: String(categoryId),
    });
  });

  it("404s for someone else's ad, a missing ad, and a bad id", async () => {
    const userId = await insertTestUser();
    const other = await insertTestUser();
    const adId = await insertAd(userId, await insertCategory());
    for (const id of [String(adId), "999999", "abc"]) {
      await expect(
        editLoader(makeArgs(other, { adId: id })),
      ).rejects.toMatchObject({ status: 404 });
    }
  });

  it("updates the ad", async () => {
    const userId = await insertTestUser();
    const categoryId = await insertCategory();
    const adId = await insertAd(userId, categoryId);
    const result = await editAction(
      makeArgs(
        userId,
        { adId: String(adId) },
        {
          _action: "updateAd",
          title: "Bass",
          description: "New text",
          categoryId: String(categoryId),
        },
      ),
    );
    expect(result).toEqual({ ok: true });
    const [row] = await db.select().from(classifiedAds);
    expect(row).toMatchObject({ title: "Bass", description: "New text" });
  });

  it("won't let another member update the ad", async () => {
    const userId = await insertTestUser();
    const other = await insertTestUser();
    const categoryId = await insertCategory();
    const adId = await insertAd(userId, categoryId);
    await expect(
      editAction(
        makeArgs(
          other,
          { adId: String(adId) },
          {
            _action: "updateAd",
            title: "Hijack",
            description: "x",
            categoryId: String(categoryId),
          },
        ),
      ),
    ).rejects.toMatchObject({ status: 404 });
    expect((await db.select().from(classifiedAds))[0].title).toBe("Guitar");
  });

  it("marks fulfilled and reopens", async () => {
    const userId = await insertTestUser();
    const adId = await insertAd(userId, await insertCategory());
    await editAction(
      makeArgs(userId, { adId: String(adId) }, { _action: "markFulfilled" }),
    );
    expect((await db.select().from(classifiedAds))[0].status).toBe("fulfilled");
    await editAction(
      makeArgs(userId, { adId: String(adId) }, { _action: "reopen" }),
    );
    expect((await db.select().from(classifiedAds))[0].status).toBe("open");
  });

  it("renews an expired ad for a fresh term", async () => {
    const userId = await insertTestUser();
    const adId = await insertAd(userId, await insertCategory());
    await db
      .update(classifiedAds)
      .set({ status: "expired", expiresAt: new Date("2020-01-01T00:00:00Z") });

    const result = await editAction(
      makeArgs(userId, { adId: String(adId) }, { _action: "renew" }),
    );

    expect(result).toEqual({ ok: true, renewed: true });
    const [ad] = await db.select().from(classifiedAds);
    expect(ad.status).toBe("open");
    expect(ad.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  it("offers renewal only to an expired ad or an open one near expiry", async () => {
    const userId = await insertTestUser();
    const adId = await insertAd(userId, await insertCategory());
    const canRenew = async () =>
      (await editLoader(makeArgs(userId, { adId: String(adId) }))).canRenew;
    const DAY = 86_400_000;

    // Just posted: a full term left.
    expect(await canRenew()).toBe(false);

    await db
      .update(classifiedAds)
      .set({ expiresAt: new Date(Date.now() + 3 * DAY) });
    expect(await canRenew()).toBe(true);

    await db.update(classifiedAds).set({
      status: "expired",
      expiresAt: new Date(Date.now() - DAY),
    });
    expect(await canRenew()).toBe(true);

    await db.update(classifiedAds).set({ status: "fulfilled" });
    expect(await canRenew()).toBe(false);
  });

  it("refuses to renew an open ad that's early in its term", async () => {
    const userId = await insertTestUser();
    const adId = await insertAd(userId, await insertCategory());
    const before = (await db.select().from(classifiedAds))[0].expiresAt;

    await expect(
      editAction(
        makeArgs(userId, { adId: String(adId) }, { _action: "renew" }),
      ),
    ).rejects.toMatchObject({ status: 404 });
    expect((await db.select().from(classifiedAds))[0].expiresAt).toEqual(
      before,
    );
  });

  it("won't let another member renew it", async () => {
    const userId = await insertTestUser();
    const other = await insertTestUser();
    const adId = await insertAd(userId, await insertCategory());
    await db.update(classifiedAds).set({ status: "expired" });
    await expect(
      editAction(makeArgs(other, { adId: String(adId) }, { _action: "renew" })),
    ).rejects.toMatchObject({ status: 404 });
    expect((await db.select().from(classifiedAds))[0].status).toBe("expired");
  });

  it("won't let another member mark it fulfilled", async () => {
    const userId = await insertTestUser();
    const other = await insertTestUser();
    const adId = await insertAd(userId, await insertCategory());
    await expect(
      editAction(
        makeArgs(other, { adId: String(adId) }, { _action: "markFulfilled" }),
      ),
    ).rejects.toMatchObject({ status: 404 });
    expect((await db.select().from(classifiedAds))[0].status).toBe("open");
  });
});

describe("classifieds: posting suspended (#208)", () => {
  it("tells a suspended member on the new page, and refuses their post", async () => {
    const userId = await insertTestUser();
    const categoryId = await insertCategory();
    await restrictUser(userId, "classifieds", null);

    expect((await newLoader(makeArgs(userId, {}))).postingSuspended).toBe(true);
    await expect(
      newAction(
        makeArgs(
          userId,
          {},
          {
            _action: "createAd",
            title: "Wanted",
            description: "x",
            categoryId: String(categoryId),
          },
        ),
      ),
    ).rejects.toMatchObject({ status: 403 });
    expect(await db.select().from(classifiedAds)).toHaveLength(0);
  });

  it("isn't triggered by a messaging suspension", async () => {
    const userId = await insertTestUser();
    await restrictUser(userId, "messaging", null);
    expect((await newLoader(makeArgs(userId, {}))).postingSuspended).toBe(
      false,
    );
  });

  it("lets a suspended member mark an ad fulfilled, but not edit or renew it", async () => {
    const userId = await insertTestUser();
    const categoryId = await insertCategory();
    const adId = await insertAd(userId, categoryId);
    await db.update(classifiedAds).set({ status: "expired" });
    await restrictUser(userId, "classifieds", null);
    const params = { adId: String(adId) };

    expect((await editLoader(makeArgs(userId, params))).postingSuspended).toBe(
      true,
    );
    const attempts: Record<string, string>[] = [
      { _action: "renew" },
      { _action: "reopen" },
      {
        _action: "updateAd",
        title: "New",
        description: "x",
        categoryId: String(categoryId),
      },
    ];
    for (const fields of attempts) {
      await expect(
        editAction(makeArgs(userId, params, fields)),
      ).rejects.toMatchObject({ status: 403 });
    }
    expect((await db.select().from(classifiedAds))[0]).toMatchObject({
      title: "Guitar",
      status: "expired",
    });

    await db.update(classifiedAds).set({ status: "open" });
    expect(
      await editAction(makeArgs(userId, params, { _action: "markFulfilled" })),
    ).toEqual({ ok: true });
    expect((await db.select().from(classifiedAds))[0].status).toBe("fulfilled");
  });
});

describe("classifieds edit: admins (#208)", () => {
  const ADMIN = ["superadmin"];

  it("lets an admin load and edit another member's ad", async () => {
    const posterId = await insertTestUser();
    const admin = await insertTestUser();
    const categoryId = await insertCategory();
    const adId = await insertAd(posterId, categoryId);
    const params = { adId: String(adId) };

    const data = await editLoader(makeArgs(admin, params, undefined, ADMIN));
    expect(data).toMatchObject({ isOwn: false, postingSuspended: false });

    const result = await editAction(
      makeArgs(
        admin,
        params,
        {
          _action: "updateAd",
          title: "Cleaned up",
          description: "Edited by an admin",
          categoryId: String(categoryId),
        },
        ADMIN,
      ),
    );
    expect(result).toEqual({ ok: true });
    expect((await db.select().from(classifiedAds))[0]).toMatchObject({
      title: "Cleaned up",
      description: "Edited by an admin",
      posterId,
    });
  });

  it("still leaves status and renewal to the poster", async () => {
    const posterId = await insertTestUser();
    const admin = await insertTestUser();
    const adId = await insertAd(posterId, await insertCategory());
    await db.update(classifiedAds).set({ status: "expired" });

    for (const _action of ["renew", "reopen", "markFulfilled"]) {
      await expect(
        editAction(makeArgs(admin, { adId: String(adId) }, { _action }, ADMIN)),
      ).rejects.toMatchObject({ status: 404 });
    }
  });

  it("still hides another member's ad from a non-admin", async () => {
    const posterId = await insertTestUser();
    const other = await insertTestUser();
    const categoryId = await insertCategory();
    const adId = await insertAd(posterId, categoryId);
    const params = { adId: String(adId) };

    await expect(editLoader(makeArgs(other, params))).rejects.toMatchObject({
      status: 404,
    });
    await expect(
      editAction(
        makeArgs(other, params, {
          _action: "updateAd",
          title: "Mine now",
          description: "x",
          categoryId: String(categoryId),
        }),
      ),
    ).rejects.toMatchObject({ status: 404 });
    expect((await db.select().from(classifiedAds))[0].title).toBe("Guitar");
  });
});
