import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { eq } from "drizzle-orm";
import { action, loader } from "~/routes/admin/classified-reports";
import { userContext } from "~/lib/auth-context";
import {
  classifiedAds,
  classifiedCategories,
  reports,
  user,
  userRestrictions,
} from "~/lib/db/schema";
import { reportTarget } from "~/lib/reports.server";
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

const ADMIN = "admin1";

function makeArgs(fields?: Record<string, string>) {
  const context = new Map();
  context.set(userContext, { id: ADMIN, roles: ["superadmin"] });
  return {
    request: new Request("http://localhost/admin/classifieds/reports", {
      method: fields ? "POST" : "GET",
      body: fields ? new URLSearchParams(fields) : undefined,
    }),
    params: {},
    context,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

let categoryCounter = 0;

async function insertReportedAd() {
  const posterId = await insertTestUser();
  const reporterId = await insertTestUser();
  categoryCounter += 1;
  const [category] = await db
    .insert(classifiedCategories)
    .values({ name: `Gear ${categoryCounter}` })
    .returning({ id: classifiedCategories.id });
  const [ad] = await db
    .insert(classifiedAds)
    .values({
      posterId,
      categoryId: category.id,
      title: "Wanted: bass",
      description: "x",
    })
    .returning({ id: classifiedAds.id });
  await reportTarget(
    { kind: "classified_ad", adId: ad.id },
    reporterId,
    "spam",
  );
  return { adId: ad.id, posterId };
}

describe("admin/classified-reports loader", () => {
  it("lists reported ads and says who is looking", async () => {
    const { adId } = await insertReportedAd();

    const data = await loader(makeArgs());

    expect(data.currentUserId).toBe(ADMIN);
    expect(data.reports.map((r) => [r.adId, r.title, r.reasons])).toEqual([
      [adId, "Wanted: bass", ["spam"]],
    ]);
  });
});

describe("admin/classified-reports action", () => {
  it("dismisses an ad's reports, leaving the ad", async () => {
    const { adId } = await insertReportedAd();

    expect(
      await action(makeArgs({ _action: "dismissAd", adId: String(adId) })),
    ).toEqual({ ok: true });

    expect((await loader(makeArgs())).reports).toEqual([]);
    expect(await db.select().from(classifiedAds)).toHaveLength(1);
    expect((await db.select().from(reports))[0].resolved).toBe(true);
  });

  it("deletes an ad and its reports", async () => {
    const { adId } = await insertReportedAd();

    await action(makeArgs({ _action: "deleteAd", adId: String(adId) }));

    expect(await db.select().from(classifiedAds)).toHaveLength(0);
    expect(await db.select().from(reports)).toHaveLength(0);
  });

  it("suspends and restores a poster's posting", async () => {
    const { posterId } = await insertReportedAd();
    const restrictions = () => db.select().from(userRestrictions);

    await action(makeArgs({ _action: "suspendPosting", userId: posterId }));
    expect(await restrictions()).toMatchObject([
      { userId: posterId, restriction: "classifieds" },
    ]);
    expect((await loader(makeArgs())).reports[0].poster.postingSuspended).toBe(
      true,
    );

    await action(makeArgs({ _action: "restorePosting", userId: posterId }));
    expect(await restrictions()).toHaveLength(0);
  });

  it("suspends a poster's account", async () => {
    const { posterId } = await insertReportedAd();

    await action(
      makeArgs({
        _action: "suspendAccount",
        userId: posterId,
        reason: "  repeated spam ",
      }),
    );

    const [poster] = await db.select().from(user).where(eq(user.id, posterId));
    expect(poster).toMatchObject({ banned: true, banReason: "repeated spam" });
  });

  it("won't suspend the acting admin", async () => {
    for (const _action of ["suspendPosting", "suspendAccount"]) {
      await expect(
        action(makeArgs({ _action, userId: ADMIN })),
      ).rejects.toMatchObject({ status: 400 });
    }
    await expect(
      action(makeArgs({ _action: "suspendPosting", userId: "" })),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("rejects an unknown action and a bad ad id", async () => {
    await expect(action(makeArgs({ _action: "nope" }))).rejects.toMatchObject({
      status: 400,
    });
    await expect(
      action(makeArgs({ _action: "deleteAd", adId: "abc" })),
    ).rejects.toMatchObject({ status: 400 });
  });
});
