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
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  stubDbTransactions,
  db,
  insertTestUser,
} from "~/test/db";
import {
  BannerAlreadyDismissedError,
  BannerNotDismissibleError,
  bannerStatus,
  countBannerDismissals,
  createBanner,
  deleteBanner,
  dismissBanner,
  getActiveBannersForUser,
  getBannerHistoryForUser,
  listBannersWithDismissalCounts,
  updateBanner,
} from "~/lib/banners.server";
import { bannerDismissals, banners } from "~/lib/db/schema";
import { eq } from "drizzle-orm";

beforeAll(async () => {
  await setupDb();
  // createBanner appends under a transaction (withPgAdvisoryLock); without
  // this it would commit the outer test transaction.
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
// The migration seeds the two original home page banners; start each test
// from an empty table (rolled back with the test's savepoint).
beforeEach(async () => {
  await db.delete(banners);
});
afterEach(rollbackDb);

const now = new Date("2026-06-15T12:00:00Z");
const earlier = new Date("2026-06-01T00:00:00Z");
const later = new Date("2026-07-01T00:00:00Z");

async function insertBanner(values: Partial<typeof banners.$inferInsert> = {}) {
  const [row] = await db
    .insert(banners)
    .values({ body: "Hello", audience: "members", ...values })
    .returning({ id: banners.id });
  return row.id;
}

async function dismissalCount(bannerId: number) {
  const rows = await db
    .select()
    .from(bannerDismissals)
    .where(eq(bannerDismissals.bannerId, bannerId));
  return rows.length;
}

describe("getActiveBannersForUser", () => {
  it("returns active banners ordered by sortOrder", async () => {
    const userId = await insertTestUser();
    const second = await insertBanner({ body: "second", sortOrder: 2 });
    const first = await insertBanner({ body: "first", sortOrder: 1 });

    const result = await getActiveBannersForUser(db, { id: userId }, now);
    expect(result.map((b) => b.id)).toEqual([first, second]);
  });

  it("hides inactive banners", async () => {
    const userId = await insertTestUser();
    await insertBanner({ active: false });
    expect(await getActiveBannersForUser(db, { id: userId }, now)).toEqual([]);
  });

  it("respects the startsAt/endsAt window", async () => {
    const userId = await insertTestUser();
    await insertBanner({ startsAt: later });
    await insertBanner({ endsAt: earlier });
    const inWindow = await insertBanner({ startsAt: earlier, endsAt: later });
    const noWindow = await insertBanner();

    const result = await getActiveBannersForUser(db, { id: userId }, now);
    expect(result.map((b) => b.id).sort()).toEqual([inWindow, noWindow].sort());
  });

  it("shows only 'everyone' banners to logged-out visitors, as non-dismissible", async () => {
    await insertBanner({ audience: "members" });
    const everyone = await insertBanner({
      audience: "everyone",
      dismissible: true,
    });

    const result = await getActiveBannersForUser(db, null, now);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ id: everyone, dismissible: false });
  });

  it("hides banners the user dismissed, but not for other users", async () => {
    const userId = await insertTestUser();
    const otherId = await insertTestUser();
    const bannerId = await insertBanner();
    await dismissBanner(userId, bannerId, db);

    expect(await getActiveBannersForUser(db, { id: userId }, now)).toEqual([]);
    expect(
      (await getActiveBannersForUser(db, { id: otherId }, now)).map(
        (b) => b.id,
      ),
    ).toEqual([bannerId]);
  });

  it("reports non-dismissible banners as non-dismissible", async () => {
    const userId = await insertTestUser();
    await insertBanner({ dismissible: false });
    const [banner] = await getActiveBannersForUser(db, { id: userId }, now);
    expect(banner.dismissible).toBe(false);
  });
});

describe("dismissBanner", () => {
  it("rejects a non-dismissible banner", async () => {
    const userId = await insertTestUser();
    const bannerId = await insertBanner({ dismissible: false });
    await expect(dismissBanner(userId, bannerId, db)).rejects.toThrow(
      BannerNotDismissibleError,
    );
  });

  it("rejects a banner that doesn't exist", async () => {
    const userId = await insertTestUser();
    await expect(dismissBanner(userId, 999999, db)).rejects.toThrow(
      BannerNotDismissibleError,
    );
  });

  it("throws a distinct error on a repeat dismissal instead of silently no-op'ing", async () => {
    const userId = await insertTestUser();
    const bannerId = await insertBanner();
    await dismissBanner(userId, bannerId, db);
    await expect(dismissBanner(userId, bannerId, db)).rejects.toThrow(
      BannerAlreadyDismissedError,
    );
    expect(await dismissalCount(bannerId)).toBe(1);
  });

  it("rejects banners that aren't showing right now, so none can be pre-dismissed", async () => {
    const userId = await insertTestUser();
    const inactive = await insertBanner({ active: false });
    const scheduled = await insertBanner({ startsAt: later });
    const expired = await insertBanner({ endsAt: earlier });

    for (const bannerId of [inactive, scheduled, expired]) {
      await expect(dismissBanner(userId, bannerId, db, now)).rejects.toThrow(
        BannerNotDismissibleError,
      );
    }
    expect(await db.select().from(bannerDismissals)).toEqual([]);
  });

  it("allows dismissing a banner inside its window", async () => {
    const userId = await insertTestUser();
    const bannerId = await insertBanner({ startsAt: earlier, endsAt: later });
    await dismissBanner(userId, bannerId, db, now);
    expect(await dismissalCount(bannerId)).toBe(1);
  });
});

describe("bannerStatus", () => {
  const base = { active: true, startsAt: null, endsAt: null };

  it("is inactive whenever the banner is turned off, even mid-window", () => {
    expect(
      bannerStatus({ active: false, startsAt: earlier, endsAt: later }, now),
    ).toBe("inactive");
  });

  it("tells scheduled, expired and active apart", () => {
    expect(bannerStatus({ ...base, startsAt: later }, now)).toBe("scheduled");
    expect(bannerStatus({ ...base, endsAt: earlier }, now)).toBe("expired");
    expect(
      bannerStatus({ ...base, startsAt: earlier, endsAt: later }, now),
    ).toBe("active");
    expect(bannerStatus(base, now)).toBe("active");
  });
});

describe("createBanner", () => {
  it("puts a banner without a sortOrder after the existing ones", async () => {
    await insertBanner({ sortOrder: 5 });
    const { id } = await createBanner({ body: "new" }, db);

    const row = await db.query.banners.findFirst({ where: eq(banners.id, id) });
    expect(row?.sortOrder).toBe(6);
  });

  it("starts at 0 when there are no banners", async () => {
    const { id } = await createBanner({ body: "first" }, db);
    const row = await db.query.banners.findFirst({ where: eq(banners.id, id) });
    expect(row?.sortOrder).toBe(0);
  });

  it("keeps an explicit sortOrder", async () => {
    const { id } = await createBanner({ body: "x", sortOrder: 0 }, db);
    await insertBanner({ sortOrder: 3 });
    const row = await db.query.banners.findFirst({ where: eq(banners.id, id) });
    expect(row?.sortOrder).toBe(0);
  });
});

describe("updateBanner", () => {
  it("updates fields and can clear the schedule", async () => {
    const id = await insertBanner({ startsAt: earlier, endsAt: later });
    await updateBanner(
      id,
      { body: "changed", startsAt: null, endsAt: null, sortOrder: 9 },
      db,
    );

    const row = await db.query.banners.findFirst({ where: eq(banners.id, id) });
    expect(row).toMatchObject({
      body: "changed",
      startsAt: null,
      endsAt: null,
      sortOrder: 9,
    });
  });

  it("leaves sortOrder alone when none is given", async () => {
    const id = await insertBanner({ sortOrder: 4 });
    await updateBanner(id, { body: "changed" }, db);
    const row = await db.query.banners.findFirst({ where: eq(banners.id, id) });
    expect(row?.sortOrder).toBe(4);
  });

  it("does not bring a banner back for someone who dismissed it", async () => {
    const userId = await insertTestUser();
    const id = await insertBanner();
    await dismissBanner(userId, id, db);

    await updateBanner(id, { body: "edited", title: "New title" }, db);

    expect(await getActiveBannersForUser(db, { id: userId }, now)).toEqual([]);
  });
});

describe("deleteBanner", () => {
  it("deletes the banner and its dismissals", async () => {
    const userId = await insertTestUser();
    const id = await insertBanner();
    await dismissBanner(userId, id, db);

    await deleteBanner(id, db);

    expect(await db.select().from(banners)).toEqual([]);
    expect(
      await db
        .select()
        .from(bannerDismissals)
        .where(eq(bannerDismissals.bannerId, id)),
    ).toEqual([]);
  });
});

describe("dismissal counts", () => {
  it("counts dismissals per banner, including banners with none", async () => {
    const a = await insertTestUser();
    const b = await insertTestUser();
    const popular = await insertBanner({ sortOrder: 0 });
    const ignored = await insertBanner({ sortOrder: 1 });
    await dismissBanner(a, popular, db);
    await dismissBanner(b, popular, db);

    const rows = await listBannersWithDismissalCounts(db);
    expect(rows.map((r) => [r.id, r.dismissalCount])).toEqual([
      [popular, 2],
      [ignored, 0],
    ]);
    expect(await countBannerDismissals(db, popular)).toBe(2);
    expect(await countBannerDismissals(db, ignored)).toBe(0);
  });
});

describe("getBannerHistoryForUser", () => {
  it("lists banners newest first, by start time or else creation time", async () => {
    const userId = await insertTestUser();
    const oldest = await insertBanner({
      startsAt: new Date("2026-01-01T00:00:00Z"),
    });
    const newest = await insertBanner({
      startsAt: new Date("2026-06-10T00:00:00Z"),
    });
    const middle = await insertBanner({
      startsAt: new Date("2026-03-01T00:00:00Z"),
    });

    const history = await getBannerHistoryForUser(db, userId, now);
    expect(history.map((h) => h.id)).toEqual([newest, middle, oldest]);
  });

  it("orders a banner with no start time by when it was created", async () => {
    const userId = await insertTestUser();
    const scheduled = await insertBanner({
      startsAt: new Date("2026-02-01T00:00:00Z"),
    });
    const unscheduled = await insertBanner();

    const history = await getBannerHistoryForUser(db, userId, now);
    // The unscheduled one was created just now, after the scheduled start.
    expect(history.map((h) => h.id)).toEqual([unscheduled, scheduled]);
    expect(history[0].postedAt).toBeInstanceOf(Date);
  });

  it("includes dismissed and expired banners, marking what's still showing", async () => {
    const userId = await insertTestUser();
    const showing = await insertBanner({
      startsAt: new Date("2026-06-03T00:00:00Z"),
    });
    const dismissed = await insertBanner({
      startsAt: new Date("2026-06-02T00:00:00Z"),
    });
    const expired = await insertBanner({
      startsAt: new Date("2026-06-01T00:00:00Z"),
      endsAt: earlier,
    });
    await dismissBanner(userId, dismissed, db);

    const history = await getBannerHistoryForUser(db, userId, now);
    expect(
      history.map((h) => [h.id, h.showing, h.dismissedAt !== null]),
    ).toEqual([
      [showing, true, false],
      [dismissed, false, true],
      [expired, false, false],
    ]);
  });

  it("leaves out inactive and not-yet-started banners", async () => {
    const userId = await insertTestUser();
    await insertBanner({ active: false });
    await insertBanner({ startsAt: later });
    const visible = await insertBanner();

    const history = await getBannerHistoryForUser(db, userId, now);
    expect(history.map((h) => h.id)).toEqual([visible]);
  });

  it("keeps a banner the member dismissed after an admin turns it off", async () => {
    const userId = await insertTestUser();
    const retired = await insertBanner({ title: "Retired" });
    await dismissBanner(userId, retired, db);
    await updateBanner(retired, { active: false }, db);

    const history = await getBannerHistoryForUser(db, userId, now);
    expect(history.map((h) => [h.id, h.showing])).toEqual([[retired, false]]);
  });

  it("still hides a deactivated banner from members who never dismissed it", async () => {
    const dismisser = await insertTestUser();
    const other = await insertTestUser();
    const retired = await insertBanner();
    await dismissBanner(dismisser, retired, db);
    await updateBanner(retired, { active: false }, db);

    expect(await getBannerHistoryForUser(db, other, now)).toEqual([]);
  });

  it("includes both audiences for a member", async () => {
    const userId = await insertTestUser();
    await insertBanner({ audience: "members" });
    await insertBanner({ audience: "everyone" });
    expect(await getBannerHistoryForUser(db, userId, now)).toHaveLength(2);
  });

  it("shows only this member's own dismissals", async () => {
    const userId = await insertTestUser();
    const otherId = await insertTestUser();
    const bannerId = await insertBanner();
    await dismissBanner(otherId, bannerId, db);

    const [entry] = await getBannerHistoryForUser(db, userId, now);
    expect(entry).toMatchObject({
      id: bannerId,
      dismissedAt: null,
      showing: true,
    });
  });
});
