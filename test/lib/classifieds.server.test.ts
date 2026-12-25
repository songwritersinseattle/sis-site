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
  classifiedCategoryExists,
  getRespondableClassifiedAd,
  classifiedAdReminderKey,
  findClassifiedAdsDueForReminder,
  createClassifiedAd,
  expireClassifiedAds,
  renewClassifiedAd,
  getClassifiedAdForEditing,
  listClassifiedCategoryOptions,
  setClassifiedAdFulfilled,
  updateClassifiedAd,
} from "~/lib/classifieds.server";
import {
  CLASSIFIED_AD_LIFETIME_DAYS,
  CLASSIFIED_AD_REMINDER_DAYS,
  CLASSIFIED_AD_RENEWAL_WINDOW_DAYS,
  classifiedAdExpiresAt,
  classifiedAds,
  classifiedCategories,
} from "~/lib/db/schema";
import {
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  stubDbTransactions,
  db,
  insertTestUser,
} from "~/test/db";
import { eq } from "drizzle-orm";
import { defineAbilitiesFor } from "~/lib/abilities";

// What the routes hand in: a signed-in member with no special roles, or a
// superadmin.
const memberAbility = (id: string) => defineAbilitiesFor({ id, roles: [] });
const adminAbility = () =>
  defineAbilitiesFor({ id: "admin", roles: ["superadmin"] });

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

async function insertCategory(name = "Gear", sortOrder = 0) {
  const [row] = await db
    .insert(classifiedCategories)
    .values({ name, sortOrder })
    .returning({ id: classifiedCategories.id });
  return row.id;
}

async function setup() {
  const posterId = await insertTestUser();
  const categoryId = await insertCategory();
  const { id } = await createClassifiedAd(
    posterId,
    { title: "Guitar", description: "Wanted", categoryId },
    db,
  );
  return { posterId, categoryId, id };
}

describe("createClassifiedAd", () => {
  it("creates an open ad owned by the poster", async () => {
    const { posterId, categoryId, id } = await setup();
    const [row] = await db
      .select()
      .from(classifiedAds)
      .where(eq(classifiedAds.id, id));
    expect(row).toMatchObject({
      posterId,
      categoryId,
      title: "Guitar",
      status: "open",
    });
  });
});

describe("getClassifiedAdForEditing", () => {
  it("returns the poster's own ad and an admin's view of anyone's, and no one else's", async () => {
    const { posterId, id } = await setup();
    const other = await insertTestUser();
    expect(
      (await getClassifiedAdForEditing(id, memberAbility(posterId), db))?.id,
    ).toBe(id);
    expect((await getClassifiedAdForEditing(id, adminAbility(), db))?.id).toBe(
      id,
    );
    expect(
      await getClassifiedAdForEditing(id, memberAbility(other), db),
    ).toBeNull();
    expect(
      await getClassifiedAdForEditing(999999, memberAbility(posterId), db),
    ).toBeNull();
  });
});

describe("updateClassifiedAd", () => {
  it("updates the poster's ad", async () => {
    const { posterId, categoryId, id } = await setup();
    expect(
      await updateClassifiedAd(
        id,
        memberAbility(posterId),
        { title: "Bass", description: "Also wanted", categoryId },
        db,
      ),
    ).toBe(true);
    const [row] = await db.select().from(classifiedAds);
    expect(row).toMatchObject({ title: "Bass", description: "Also wanted" });
  });

  it("refuses to update someone else's ad", async () => {
    const { categoryId, id } = await setup();
    const other = await insertTestUser();
    expect(
      await updateClassifiedAd(
        id,
        memberAbility(other),
        { title: "Hijack", description: "x", categoryId },
        db,
      ),
    ).toBe(false);
    const [row] = await db.select().from(classifiedAds);
    expect(row.title).toBe("Guitar");
  });
});

describe("an admin and someone else's ad", () => {
  it("can edit its content", async () => {
    const { categoryId, id } = await setup();
    expect(
      await updateClassifiedAd(
        id,
        adminAbility(),
        { title: "Moderated", description: "Edited", categoryId },
        db,
      ),
    ).toBe(true);
    expect((await db.select().from(classifiedAds))[0].title).toBe("Moderated");
  });

  it("can't mark it fulfilled or renew it, which stay with the poster", async () => {
    const { id } = await setup();
    await db
      .update(classifiedAds)
      .set({ expiresAt: new Date(Date.now() + DAY_MS) });
    expect(await setClassifiedAdFulfilled(id, adminAbility(), true, db)).toBe(
      false,
    );
    expect(await renewClassifiedAd(id, adminAbility(), new Date(), db)).toBe(
      false,
    );
    expect((await db.select().from(classifiedAds))[0].status).toBe("open");
  });
});

describe("setClassifiedAdFulfilled", () => {
  it("marks fulfilled and reopens", async () => {
    const { posterId, id } = await setup();
    expect(
      await setClassifiedAdFulfilled(id, memberAbility(posterId), true, db),
    ).toBe(true);
    expect((await db.select().from(classifiedAds))[0].status).toBe("fulfilled");
    expect(
      await setClassifiedAdFulfilled(id, memberAbility(posterId), false, db),
    ).toBe(true);
    expect((await db.select().from(classifiedAds))[0].status).toBe("open");
  });

  it("does nothing for someone else's ad", async () => {
    const { id } = await setup();
    const other = await insertTestUser();
    expect(
      await setClassifiedAdFulfilled(id, memberAbility(other), true, db),
    ).toBe(false);
    expect((await db.select().from(classifiedAds))[0].status).toBe("open");
  });

  it("can't touch an expired ad", async () => {
    const { posterId, id } = await setup();
    await db.update(classifiedAds).set({ status: "expired" });
    expect(
      await setClassifiedAdFulfilled(id, memberAbility(posterId), true, db),
    ).toBe(false);
    expect(
      await setClassifiedAdFulfilled(id, memberAbility(posterId), false, db),
    ).toBe(false);
    expect((await db.select().from(classifiedAds))[0].status).toBe("expired");
  });
});

const DAY_MS = 86_400_000;

async function onlyAd() {
  return (await db.select().from(classifiedAds))[0];
}

describe("expiry (#206)", () => {
  it("gives a new ad a full term", async () => {
    const before = Date.now();
    await setup();
    const { expiresAt } = await onlyAd();
    const term = CLASSIFIED_AD_LIFETIME_DAYS * DAY_MS;
    expect(expiresAt.getTime()).toBeGreaterThanOrEqual(before + term);
    expect(expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + term);
  });

  it("classifiedAdExpiresAt adds the lifetime to a date", () => {
    const from = new Date("2026-01-01T00:00:00Z");
    expect(classifiedAdExpiresAt(from)).toEqual(
      new Date(from.getTime() + CLASSIFIED_AD_LIFETIME_DAYS * DAY_MS),
    );
  });
});

describe("expireClassifiedAds", () => {
  const now = new Date("2026-06-01T00:00:00Z");

  it("expires open ads past their term and reports how many", async () => {
    await setup();
    await db
      .update(classifiedAds)
      .set({ expiresAt: new Date(now.getTime() - 1000) });

    expect(await expireClassifiedAds(now, db)).toBe(1);
    expect((await onlyAd()).status).toBe("expired");
  });

  it("leaves an ad still in its term, and ones not open, alone", async () => {
    const { posterId, categoryId } = await setup();
    const past = new Date(now.getTime() - DAY_MS);
    const insert = (status: "fulfilled" | "expired", expiresAt: Date) =>
      db.insert(classifiedAds).values({
        posterId,
        categoryId,
        title: status,
        description: "x",
        status,
        expiresAt,
      });
    await db
      .update(classifiedAds)
      .set({ expiresAt: new Date(now.getTime() + DAY_MS) });
    await insert("fulfilled", past);
    await insert("expired", past);

    expect(await expireClassifiedAds(now, db)).toBe(0);
    const rows = await db.select().from(classifiedAds);
    expect(rows.map((r) => r.status).sort()).toEqual([
      "expired",
      "fulfilled",
      "open",
    ]);
  });
});

describe("renewClassifiedAd", () => {
  const now = new Date("2026-06-01T00:00:00Z");
  const fresh = classifiedAdExpiresAt(now);

  const window = CLASSIFIED_AD_RENEWAL_WINDOW_DAYS * DAY_MS;

  it("gives an open ad near its expiry a fresh term", async () => {
    const { posterId, id } = await setup();
    await db
      .update(classifiedAds)
      .set({ expiresAt: new Date(now.getTime() + 2 * DAY_MS) });
    expect(await renewClassifiedAd(id, memberAbility(posterId), now, db)).toBe(
      true,
    );
    expect(await onlyAd()).toMatchObject({ status: "open", expiresAt: fresh });
  });

  it("only renews an open ad once it's within the renewal window", async () => {
    const { posterId, id } = await setup();
    const early = new Date(now.getTime() + window + 1000);
    await db.update(classifiedAds).set({ expiresAt: early });
    expect(await renewClassifiedAd(id, memberAbility(posterId), now, db)).toBe(
      false,
    );
    expect((await onlyAd()).expiresAt).toEqual(early);

    // Exactly at the edge of the window counts.
    await db
      .update(classifiedAds)
      .set({ expiresAt: new Date(now.getTime() + window) });
    expect(await renewClassifiedAd(id, memberAbility(posterId), now, db)).toBe(
      true,
    );
  });

  it("reopens an expired ad, however long ago it expired", async () => {
    const { posterId, id } = await setup();
    await db.update(classifiedAds).set({ status: "expired" });
    expect(await renewClassifiedAd(id, memberAbility(posterId), now, db)).toBe(
      true,
    );
    expect(await onlyAd()).toMatchObject({ status: "open", expiresAt: fresh });
  });

  it("won't renew a fulfilled ad or someone else's", async () => {
    const { posterId, id } = await setup();
    const other = await insertTestUser();
    // Within the window, so it's the poster check that refuses.
    await db
      .update(classifiedAds)
      .set({ expiresAt: new Date(now.getTime() + DAY_MS) });
    expect(await renewClassifiedAd(id, memberAbility(other), now, db)).toBe(
      false,
    );
    await db.update(classifiedAds).set({ status: "fulfilled" });
    expect(await renewClassifiedAd(id, memberAbility(posterId), now, db)).toBe(
      false,
    );
    expect((await onlyAd()).status).toBe("fulfilled");
  });

  it("starts a fresh term when a fulfilled ad is reopened", async () => {
    const { posterId, id } = await setup();
    const stale = new Date("2020-01-01T00:00:00Z");
    await db
      .update(classifiedAds)
      .set({ status: "fulfilled", expiresAt: stale });
    expect(
      await setClassifiedAdFulfilled(id, memberAbility(posterId), false, db),
    ).toBe(true);
    const ad = await onlyAd();
    expect(ad.status).toBe("open");
    expect(ad.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });
});

describe("expiry reminders (#490)", () => {
  const now = new Date("2026-06-01T00:00:00Z");
  const window = CLASSIFIED_AD_REMINDER_DAYS * DAY_MS;
  const expiringIn = (ms: number) =>
    db.update(classifiedAds).set({ expiresAt: new Date(now.getTime() + ms) });

  it("finds an open ad inside the window, with its expiry", async () => {
    const { id } = await setup();
    await expiringIn(2 * DAY_MS);

    expect(await findClassifiedAdsDueForReminder(now, db)).toEqual([
      { id, expiresAt: new Date(now.getTime() + 2 * DAY_MS) },
    ]);
  });

  it("is inclusive at the edge of the window and not before it", async () => {
    const { id } = await setup();
    await expiringIn(window + 1000);
    expect(await findClassifiedAdsDueForReminder(now, db)).toEqual([]);

    await expiringIn(window);
    expect(
      (await findClassifiedAdsDueForReminder(now, db)).map((ad) => ad.id),
    ).toEqual([id]);
  });

  it("skips ads that already expired or aren't open", async () => {
    const { posterId, categoryId } = await setup();
    await expiringIn(-1000);
    for (const status of ["fulfilled", "expired"] as const) {
      await db.insert(classifiedAds).values({
        posterId,
        categoryId,
        title: status,
        description: "x",
        status,
        expiresAt: new Date(now.getTime() + DAY_MS),
      });
    }

    expect(await findClassifiedAdsDueForReminder(now, db)).toEqual([]);
  });

  it("keys a reminder by the ad and its expiry, so a new term is a new key", async () => {
    const { id, posterId } = await setup();
    await expiringIn(DAY_MS);
    const before = classifiedAdReminderKey(await onlyAd());

    expect(await renewClassifiedAd(id, memberAbility(posterId), now, db)).toBe(
      true,
    );
    const after = classifiedAdReminderKey(await onlyAd());

    expect(before).toBe(
      `classified-ad-reminder:${id}:${now.getTime() + DAY_MS}`,
    );
    expect(after).not.toBe(before);
  });
});

describe("categories", () => {
  it("lists category options in order and checks existence", async () => {
    const b = await insertCategory("B", 1);
    const a = await insertCategory("A", 0);
    expect(await listClassifiedCategoryOptions(db)).toEqual([
      { id: a, name: "A" },
      { id: b, name: "B" },
    ]);
    expect(await classifiedCategoryExists(a, db)).toBe(true);
    expect(await classifiedCategoryExists(999999, db)).toBe(false);
  });
});

describe("getRespondableClassifiedAd", () => {
  it("returns another member's open ad", async () => {
    const { id, posterId } = await setup();
    const viewer = await insertTestUser();
    expect(
      await getRespondableClassifiedAd(String(id), viewer, db),
    ).toMatchObject({
      id,
      posterId,
      title: "Guitar",
    });
  });

  it("is null for the viewer's own ad", async () => {
    const { id, posterId } = await setup();
    expect(
      await getRespondableClassifiedAd(String(id), posterId, db),
    ).toBeNull();
  });

  it("is null for a fulfilled ad, a missing one, or a bad id", async () => {
    const { id, posterId } = await setup();
    const viewer = await insertTestUser();
    await setClassifiedAdFulfilled(id, memberAbility(posterId), true, db);
    expect(await getRespondableClassifiedAd(String(id), viewer, db)).toBeNull();
    expect(await getRespondableClassifiedAd("9999", viewer, db)).toBeNull();
    expect(await getRespondableClassifiedAd("abc", viewer, db)).toBeNull();
    expect(await getRespondableClassifiedAd(null, viewer, db)).toBeNull();
  });
});
