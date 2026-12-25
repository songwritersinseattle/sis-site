import {
  vi,
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
// Reporting emails admins; keep the real module for everything else.
vi.mock("~/lib/events/emails.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/lib/events/emails.server")>()),
  sendReportedNotification: vi
    .fn<() => Promise<void>>()
    .mockResolvedValue(undefined),
}));

import { action, loader } from "~/routes/classifieds/detail";
import { sendReportedNotification } from "~/lib/events/emails.server";
import { readDbContext } from "~/lib/db-context";
import { userContext } from "~/lib/auth-context";
import {
  reports,
  classifiedAds,
  classifiedCategories,
  user as userTable,
  userRoles,
  type ClassifiedStatus,
} from "~/lib/db/schema";
import { eq } from "drizzle-orm";
import { insertAttachment } from "~/test/attachments";
import {
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  stubDbTransactions,
  db,
  insertTestUser,
  insertCredentialAccount,
} from "~/test/db";

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

function makeArgs(viewerId: string, adId: string) {
  const context = new Map();
  context.set(readDbContext, db);
  context.set(userContext, { id: viewerId });
  return {
    request: new Request(`http://localhost/classifieds/${adId}`),
    params: { adId },
    context,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

function makePostArgs(
  viewerId: string,
  adId: string,
  fields: Record<string, string>,
) {
  const context = new Map();
  context.set(readDbContext, db);
  context.set(userContext, { id: viewerId });
  return {
    request: new Request(`http://localhost/classifieds/${adId}`, {
      method: "POST",
      body: new URLSearchParams(fields),
    }),
    params: { adId },
    context,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

async function insertAd(posterId: string, status: ClassifiedStatus = "open") {
  const [category] = await db
    .insert(classifiedCategories)
    .values({ name: `Gear ${posterId}`, sortOrder: 0 })
    .returning({ id: classifiedCategories.id });
  const [ad] = await db
    .insert(classifiedAds)
    .values({
      posterId,
      categoryId: category.id,
      title: "Wanted: bass",
      description: "Looking for a **bass**.\n\nMust be *clean*.",
      status,
      createdAt: new Date("2026-03-05T20:00:00Z"),
    })
    .returning({ id: classifiedAds.id });
  return ad.id;
}

describe("classifieds detail", () => {
  it("loads the full ad for another member", async () => {
    const poster = await insertTestUser();
    const viewer = await insertTestUser();
    const adId = await insertAd(poster);

    const { ad } = await loader(makeArgs(viewer, String(adId)));

    expect(ad).toMatchObject({
      id: adId,
      title: "Wanted: bass",
      description: "Looking for a **bass**.\n\nMust be *clean*.",
      status: "open",
      categoryName: `Gear ${poster}`,
      createdAt: new Date("2026-03-05T20:00:00Z"),
      isOwn: false,
    });
    expect(ad.posterId).toBe(poster);
  });

  it("loads the ad's photos in display order", async () => {
    const poster = await insertTestUser();
    const viewer = await insertTestUser();
    const adId = await insertAd(poster);
    const [second, first] = await Promise.all(
      [1, 0].map((position) =>
        insertAttachment({
          recordType: "classified_ad",
          recordId: adId,
          name: "photos",
          createdById: poster,
          position,
        }),
      ),
    );

    const { ad } = await loader(makeArgs(viewer, String(adId)));

    expect(ad.images.map((i) => i.id)).toEqual([first.id, second.id]);
    expect(ad.images[0].url).toContain(first.blob.key);
  });

  it("has no photos for an ad without any", async () => {
    const poster = await insertTestUser();
    const adId = await insertAd(poster);
    expect(
      (await loader(makeArgs(await insertTestUser(), String(adId)))).ad.images,
    ).toEqual([]);
  });

  it("flags the poster's own ad", async () => {
    const poster = await insertTestUser();
    const adId = await insertAd(poster);
    const { ad } = await loader(makeArgs(poster, String(adId)));
    expect(ad.isOwn).toBe(true);
  });

  it("still loads fulfilled and expired ads", async () => {
    const poster = await insertTestUser();
    const viewer = await insertTestUser();
    const fulfilled = await insertAd(poster, "fulfilled");
    expect((await loader(makeArgs(viewer, String(fulfilled)))).ad.status).toBe(
      "fulfilled",
    );
  });

  describe("canRespond", () => {
    // A member who signed up for real (has a credential account); without
    // one, getPublicProfile treats the user as an unclaimed placeholder.
    const insertClaimedPoster = async () => {
      const poster = await insertTestUser();
      await insertCredentialAccount(poster);
      return poster;
    };
    const canRespond = async (viewer: string, adId: number) =>
      (await loader(makeArgs(viewer, String(adId)))).ad.canRespond;

    it("is true for another member's open ad", async () => {
      const poster = await insertClaimedPoster();
      const viewer = await insertTestUser();
      expect(await canRespond(viewer, await insertAd(poster))).toBe(true);
    });

    it("is false on your own ad", async () => {
      const poster = await insertTestUser();
      expect(await canRespond(poster, await insertAd(poster))).toBe(false);
    });

    it("is false once the ad is fulfilled or expired", async () => {
      const poster = await insertClaimedPoster();
      const viewer = await insertTestUser();
      expect(
        await canRespond(viewer, await insertAd(poster, "fulfilled")),
      ).toBe(false);
    });

    it("is true even when the poster's profile is invisible", async () => {
      const poster = await insertClaimedPoster();
      const viewer = await insertTestUser();
      await db
        .update(userTable)
        .set({ profileVisibility: "invisible" })
        .where(eq(userTable.id, poster));
      expect(await canRespond(viewer, await insertAd(poster))).toBe(true);
    });

    it("is false when the poster is deactivated or unclaimed", async () => {
      const viewer = await insertTestUser();
      const banned = await insertClaimedPoster();
      await db
        .update(userTable)
        .set({ banned: true })
        .where(eq(userTable.id, banned));
      expect(await canRespond(viewer, await insertAd(banned))).toBe(false);

      const unclaimed = await insertTestUser();
      expect(await canRespond(viewer, await insertAd(unclaimed))).toBe(false);
    });
  });

  it("404s for a missing or non-numeric id", async () => {
    const viewer = await insertTestUser();
    await expect(loader(makeArgs(viewer, "9999"))).rejects.toMatchObject({
      status: 404,
    });
    await expect(loader(makeArgs(viewer, "abc"))).rejects.toMatchObject({
      status: 404,
    });
  });
});

describe("classifieds detail: reporting", () => {
  it("reports an ad, emails admins once, and then shows it as reported", async () => {
    const poster = await insertTestUser();
    const reporter = await insertTestUser();
    await db.insert(userTable).values({
      id: "admin",
      name: "admin",
      email: "admin@example.com",
    });
    await db.insert(userRoles).values({ userId: "admin", role: "superadmin" });
    const adId = await insertAd(poster);
    vi.mocked(sendReportedNotification).mockClear();

    expect(
      (await loader(makeArgs(reporter, String(adId)))).ad.alreadyReported,
    ).toBe(false);

    const first = await action(
      makePostArgs(reporter, String(adId), { _action: "reportAd" }),
    );
    expect(first).toEqual({ ok: true, isNew: true });
    expect(await db.select().from(reports)).toHaveLength(1);
    expect(sendReportedNotification).toHaveBeenCalledTimes(1);

    // A repeat just confirms: no second report, no second email.
    const again = await action(
      makePostArgs(reporter, String(adId), { _action: "reportAd" }),
    );
    expect(again).toEqual({ ok: true, isNew: false });
    expect(await db.select().from(reports)).toHaveLength(1);
    expect(sendReportedNotification).toHaveBeenCalledTimes(1);

    expect(
      (await loader(makeArgs(reporter, String(adId)))).ad.alreadyReported,
    ).toBe(true);
    expect(
      (await loader(makeArgs(await insertTestUser(), String(adId)))).ad
        .alreadyReported,
    ).toBe(false);
  });

  it("passes the reason along", async () => {
    const poster = await insertTestUser();
    const reporter = await insertTestUser();
    const adId = await insertAd(poster);

    await action(
      makePostArgs(reporter, String(adId), {
        _action: "reportAd",
        reason: "Scam",
      }),
    );

    expect((await db.select().from(reports))[0].reason).toBe("Scam");
  });

  it("won't let a poster report their own ad", async () => {
    const poster = await insertTestUser();
    const adId = await insertAd(poster);

    const result = await action(
      makePostArgs(poster, String(adId), { _action: "reportAd" }),
    );

    expect(result).toEqual({ error: "You can't report your own ad" });
    expect(await db.select().from(reports)).toHaveLength(0);
    expect(
      (await loader(makeArgs(poster, String(adId)))).ad.alreadyReported,
    ).toBe(false);
  });

  it("rejects an unknown action and a bad ad id", async () => {
    const viewer = await insertTestUser();
    const adId = await insertAd(await insertTestUser());

    await expect(
      action(makePostArgs(viewer, String(adId), { _action: "nope" })),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      action(makePostArgs(viewer, "abc", { _action: "reportAd" })),
    ).rejects.toMatchObject({ status: 404 });
    expect(
      await action(makePostArgs(viewer, "9999", { _action: "reportAd" })),
    ).toEqual({ error: "Ad not found" });
  });
});
