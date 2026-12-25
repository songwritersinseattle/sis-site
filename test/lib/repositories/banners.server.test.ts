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
import * as repo from "~/lib/repositories/banners.server";
import { banners, user } from "~/lib/db/schema";
import { insertDismissal } from "~/lib/repositories/bannerDismissals.server";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
// A migration seeds a live banner; these tests start from none.
beforeEach(async () => {
  await db.delete(banners);
});
afterEach(rollbackDb);

const addUser = (id: string) =>
  db.insert(user).values({ id, name: id, email: `${id}@example.com` });

const now = new Date("2030-01-01T00:00:00Z");

const banner = (body: string, values = {}) =>
  repo.insertBanner(db, {
    body,
    active: true,
    audience: "everyone",
    dismissible: true,
    sortOrder: 0,
    ...values,
  });

describe("banners repository", () => {
  it("shows each viewer live banners for their audience, less dismissals", async () => {
    await addUser("ann");
    const open = await banner("open");
    await banner("members", { audience: "members" });
    await banner("off", { active: false });
    await banner("later", { startsAt: new Date("2030-02-01T00:00:00Z") });
    const bodies = async (userId: string | null) =>
      (await repo.listLiveBannersForViewer(db, userId, now)).map((b) => b.body);

    expect(await bodies(null)).toEqual(["open"]);
    expect(await bodies("ann")).toEqual(["open", "members"]);

    await insertDismissal(db, { bannerId: open.id, userId: "ann" });
    expect(await bodies("ann")).toEqual(["members"]);
    expect(await repo.listBannerHistory(db, "ann", now)).toHaveLength(2);
    expect(await repo.listBannersWithDismissalCounts(db)).toContainEqual(
      expect.objectContaining({ body: "open", dismissalCount: 1 }),
    );
  });

  it("finds, updates and deletes one banner", async () => {
    expect(await repo.findMaxBannerSortOrder(db)).toBeNull();
    const a = await banner("a", { sortOrder: 3 });
    const b = await banner("b", { dismissible: false });

    expect(await repo.findMaxBannerSortOrder(db)).toBe(3);
    expect(await repo.findLiveDismissibleBanner(db, a.id, now)).toBeDefined();
    expect(await repo.findLiveDismissibleBanner(db, b.id, now)).toBeUndefined();

    await repo.updateBanner(db, a.id, { body: "edited" });
    expect((await repo.findBannerById(db, a.id))?.body).toBe("edited");

    await repo.deleteBanner(db, a.id);
    expect(await repo.findBannerById(db, a.id)).toBeUndefined();
    expect(await repo.findBannerById(db, b.id)).toBeDefined();
  });
});
