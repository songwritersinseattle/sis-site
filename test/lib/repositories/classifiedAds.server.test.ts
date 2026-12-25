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
import * as repo from "~/lib/repositories/classifiedAds.server";
import { seedMessaging } from "./messagingFixtures";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

const now = new Date("2030-01-01T00:00:00Z");
const expiry = new Date("2030-02-01T00:00:00Z");
const later = new Date("2030-03-01T00:00:00Z");

describe("classifiedAds repository", () => {
  it("reads one ad and the open listing", async () => {
    const s = await seedMessaging();
    const page = { limit: 10, offset: 0 };

    expect((await repo.findAdById(db, s.adId))?.title).toBe("Amp");
    expect((await repo.findAdWithPoster(db, s.adId))?.poster.name).toBe("ann");
    expect(await repo.findAdForView(db, s.adId)).toMatchObject({
      categoryName: "Test gear",
      posterName: "ann",
    });
    expect(await repo.countOpenAds(db, s.categoryId)).toBe(1);
    expect(await repo.listOpenAds(db, s.categoryId, page)).toHaveLength(1);
    expect(await repo.listAdsForModeration(db, [s.adId])).toMatchObject([
      { posterId: "ann", postingRestrictionId: null },
    ]);
    expect(await repo.listAdIdsOfPoster(db, "ann")).toEqual([{ id: s.adId }]);
    expect(await repo.countAdsInCategory(db, s.categoryId)).toBe(1);
    expect(await repo.listOpenAdsExpiringBetween(db, now, expiry)).toHaveLength(
      1,
    );
    expect(await repo.listOpenAdsExpiringBetween(db, expiry, later)).toEqual(
      [],
    );
  });

  it("changes status only from the states allowed", async () => {
    const { adId } = await seedMessaging();

    expect(
      await repo.updateAdInStatus(db, adId, "fulfilled", { status: "open" }),
    ).toEqual([]);
    expect(await repo.reopenRenewableAd(db, adId, now, later)).toEqual([]);
    expect(await repo.expireOpenAds(db, now)).toEqual([]);
    expect(await repo.expireOpenAds(db, later)).toEqual([{ id: adId }]);
    expect(await repo.reopenRenewableAd(db, adId, now, later)).toEqual([
      { id: adId },
    ]);
    expect(await repo.updateAd(db, adId, { title: "Cab" })).toEqual([
      { id: adId },
    ]);
    await repo.deleteAd(db, adId);
    expect(await repo.findAdById(db, adId)).toBeUndefined();
  });
});
