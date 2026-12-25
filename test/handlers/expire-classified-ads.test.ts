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
  classifiedAds,
  classifiedCategories,
  workClaims,
} from "~/lib/db/schema";
import { remindExpiringClassifiedAds } from "~/handlers/expire-classified-ads";
import { classifiedAdReminderKey } from "~/lib/classifieds.server";
import { claimWork } from "~/lib/workClaims.server";

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

const NOW = new Date("2026-06-01T12:00:00Z");
const DAY = 86_400_000;
let counter = 0;

async function insertAd(expiresAt: Date, title = "Wanted: bass") {
  const posterId = await insertTestUser();
  counter += 1;
  const [category] = await db
    .insert(classifiedCategories)
    .values({ name: `Gear ${counter}` })
    .returning({ id: classifiedCategories.id });
  const [ad] = await db
    .insert(classifiedAds)
    .values({
      posterId,
      categoryId: category.id,
      title,
      description: "x",
      expiresAt,
    })
    .returning({ id: classifiedAds.id });
  return ad.id;
}

/** The ads whose reminder has been sent (claimed and completed). */
const reminded = async () =>
  (await db.select().from(workClaims))
    .filter((claim) => claim.completedAt !== null)
    .map((claim) => Number(claim.key.split(":")[1]))
    .sort();

describe("remindExpiringClassifiedAds", () => {
  it("queues one reminder per ad that's come within the window, once", async () => {
    const soon = await insertAd(new Date(NOW.getTime() + 2 * DAY));
    await insertAd(new Date(NOW.getTime() + 20 * DAY));
    const enqueue = vi
      .fn<(payload: { adId: number }) => Promise<void>>()
      .mockResolvedValue(undefined);

    expect(await remindExpiringClassifiedAds(NOW, enqueue)).toBe(1);
    expect(enqueue).toHaveBeenCalledWith({ adId: soon });

    // The next sweep has nothing new to send.
    enqueue.mockClear();
    expect(await remindExpiringClassifiedAds(NOW, enqueue)).toBe(0);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("queues a reminder for an ad only when it enters the window, not before", async () => {
    const adId = await insertAd(new Date(NOW.getTime() + 4 * DAY));
    const enqueue = vi
      .fn<(payload: { adId: number }) => Promise<void>>()
      .mockResolvedValue(undefined);

    expect(await remindExpiringClassifiedAds(NOW, enqueue)).toBe(0);
    // A day later it's inside the 3-day window.
    expect(
      await remindExpiringClassifiedAds(new Date(NOW.getTime() + DAY), enqueue),
    ).toBe(1);
    expect(enqueue).toHaveBeenCalledWith({ adId });
  });

  it("releases an ad it couldn't queue so the next sweep retries it, and reports the failure", async () => {
    const failing = await insertAd(new Date(NOW.getTime() + DAY), "Fails");
    const working = await insertAd(new Date(NOW.getTime() + DAY), "Works");
    const enqueue = vi
      .fn<(payload: { adId: number }) => Promise<void>>()
      .mockImplementation(async ({ adId }) => {
        if (adId === failing) throw new Error("queue down");
      });

    await expect(remindExpiringClassifiedAds(NOW, enqueue)).rejects.toThrow(
      "Couldn't queue 1 classified ad reminder(s)",
    );

    // The one that worked stays claimed; the one that didn't can be retried.
    expect(await reminded()).toEqual([working]);
    enqueue.mockReset().mockResolvedValue(undefined);
    expect(await remindExpiringClassifiedAds(NOW, enqueue)).toBe(1);
    expect(enqueue).toHaveBeenCalledWith({ adId: failing });
  });

  it("reminds an ad again when it's renewed into a new term, but not within the same one", async () => {
    const adId = await insertAd(new Date(NOW.getTime() + DAY));
    const enqueue = vi
      .fn<(payload: { adId: number }) => Promise<void>>()
      .mockResolvedValue(undefined);
    await remindExpiringClassifiedAds(NOW, enqueue);
    expect(enqueue).toHaveBeenCalledTimes(1);

    // Renewed: a new expiry, and so a new term, which comes due 27 days on.
    await db
      .update(classifiedAds)
      .set({ expiresAt: new Date(NOW.getTime() + 30 * DAY) });
    const later = new Date(NOW.getTime() + 28 * DAY);
    expect(await remindExpiringClassifiedAds(later, enqueue)).toBe(1);
    expect(enqueue).toHaveBeenCalledTimes(2);
    expect(enqueue).toHaveBeenLastCalledWith({ adId });

    // Still the same term an hour later.
    expect(
      await remindExpiringClassifiedAds(
        new Date(later.getTime() + 3_600_000),
        enqueue,
      ),
    ).toBe(0);
  });

  it("retries a reminder whose run died before queueing it, once its lease has run out", async () => {
    const adId = await insertAd(new Date(NOW.getTime() + DAY));
    const enqueue = vi
      .fn<(payload: { adId: number }) => Promise<void>>()
      .mockResolvedValue(undefined);
    // A run that claimed the reminder and then died: claimed, never completed.
    const [ad] = await db.select().from(classifiedAds);
    await claimWork("expire-classified-ads", [classifiedAdReminderKey(ad)], {
      now: NOW,
      leaseMs: 30 * 60 * 1000,
    });

    // The next sweep, within the lease: someone may still be doing it.
    expect(
      await remindExpiringClassifiedAds(
        new Date(NOW.getTime() + 60_000),
        enqueue,
      ),
    ).toBe(0);

    // After the lease: it's taken over and sent.
    expect(
      await remindExpiringClassifiedAds(
        new Date(NOW.getTime() + 31 * 60 * 1000),
        enqueue,
      ),
    ).toBe(1);
    expect(enqueue).toHaveBeenCalledWith({ adId });
  });
});
