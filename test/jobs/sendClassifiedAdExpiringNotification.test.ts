import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { mailTransport, sentMail } from "~/test/mail";
import { eq } from "drizzle-orm";
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";
import {
  classifiedAds,
  classifiedCategories,
  notificationOverrides,
  user,
} from "~/lib/db/schema";
import { sendClassifiedAdExpiringNotificationJob } from "~/jobs/sendClassifiedAdExpiringNotification";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

const DAY = 86_400_000;
const inDays = (days: number) => new Date(Date.now() + days * DAY);

async function insertAd(
  overrides: Partial<typeof classifiedAds.$inferInsert> = {},
  poster: Partial<typeof user.$inferInsert> = {},
) {
  await db.insert(user).values({
    id: "poster",
    name: "Pat Poster",
    email: "pat@example.com",
    ...poster,
  });
  const [category] = await db
    .insert(classifiedCategories)
    .values({ name: "Gear" })
    .returning({ id: classifiedCategories.id });
  const [ad] = await db
    .insert(classifiedAds)
    .values({
      posterId: "poster",
      categoryId: category.id,
      title: "Wanted: bass",
      description: "x",
      expiresAt: inDays(2),
      ...overrides,
    })
    .returning({ id: classifiedAds.id });
  return ad.id;
}

async function run(adId: number) {
  await sendClassifiedAdExpiringNotificationJob.handler(
    { adId },
    { db, mailTransport, listmonk: null },
  );
}

describe("sendClassifiedAdExpiringNotificationJob.handler", () => {
  it("emails the poster, naming the ad and when it expires, with a link to renew", async () => {
    const adId = await insertAd();

    await run(adId);

    expect(sentMail).toHaveLength(1);
    const [mail] = sentMail;
    expect(mail.to).toBe("pat@example.com");
    expect(mail.subject).toContain("expires on");
    expect(mail.text).toContain("Wanted: bass");
    expect(mail.text).toContain(`/classifieds/${adId}/edit`);
  });

  it("sends nothing for an ad that was renewed since, so it's no longer about to expire", async () => {
    const adId = await insertAd({ expiresAt: inDays(30) });
    await run(adId);
    expect(sentMail).toEqual([]);
  });

  it("sends nothing for an ad that expired, was fulfilled, or no longer exists", async () => {
    const expired = await insertAd({ status: "expired" });
    await run(expired);
    expect(sentMail).toEqual([]);

    await db
      .update(classifiedAds)
      .set({ status: "fulfilled" })
      .where(eq(classifiedAds.id, expired));
    await run(expired);
    expect(sentMail).toEqual([]);

    await db.delete(classifiedAds).where(eq(classifiedAds.id, expired));
    await run(expired);
    expect(sentMail).toEqual([]);
  });

  it("sends nothing for an ad whose expiry has already passed", async () => {
    const adId = await insertAd({ expiresAt: new Date(Date.now() - 1000) });
    await run(adId);
    expect(sentMail).toEqual([]);
  });

  it("sends nothing to a poster who opted out", async () => {
    const adId = await insertAd();
    await db.insert(notificationOverrides).values({
      userId: "poster",
      notificationType: "classifiedAdExpiring",
      enabled: false,
    });
    await run(adId);
    expect(sentMail).toEqual([]);
  });

  it("sends nothing to a suspended poster", async () => {
    const adId = await insertAd({}, { banned: true });
    await run(adId);
    expect(sentMail).toEqual([]);
  });
});
