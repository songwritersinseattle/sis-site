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
  attachments,
  blobs,
  classifiedAds,
  classifiedCategories,
  conversations,
  reports,
  user,
} from "~/lib/db/schema";
import {
  deleteClassifiedAd,
  dismissClassifiedAdReports,
  getReportedClassifiedAds,
} from "~/lib/classifiedModeration.server";
import { startConversationWithMessage } from "~/lib/messages.server";
import { reportTarget } from "~/lib/reports.server";
import { restrictUser } from "~/lib/userRestrictions.server";
import { fileStore } from "~/test/storage";
import { insertAttachment } from "~/test/attachments";

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

let categoryCounter = 0;

async function insertAd(title = "Wanted: bass") {
  const posterId = await insertTestUser();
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
      title,
      description: "Looking for a bass.",
    })
    .returning({ id: classifiedAds.id });
  return { adId: ad.id, posterId, categoryName: `Gear ${categoryCounter}` };
}

const report = (adId: number, reporterId: string, reason?: string) =>
  reportTarget({ kind: "classified_ad", adId }, reporterId, reason);

describe("getReportedClassifiedAds", () => {
  it("is empty with no unresolved reports", async () => {
    await insertAd();
    expect(await getReportedClassifiedAds(db)).toEqual([]);
  });

  it("lists a reported ad with its report details and poster", async () => {
    const { adId, posterId, categoryName } = await insertAd();
    await db.insert(user).values({
      id: "rita",
      name: "Rita",
      email: "rita@example.com",
    });
    await report(adId, "rita", "spam");

    const [item] = await getReportedClassifiedAds(db);

    expect(item).toMatchObject({
      adId,
      title: "Wanted: bass",
      description: "Looking for a bass.",
      status: "open",
      categoryName,
      reportCount: 1,
      reasons: ["spam"],
      reporterNames: ["Rita"],
      poster: {
        userId: posterId,
        banned: false,
        postingSuspended: false,
      },
    });
    expect(item.createdAt).toBeInstanceOf(Date);
  });

  it("includes the ad's photos, in order", async () => {
    const { adId, posterId } = await insertAd();
    const [second, first] = await Promise.all(
      [1, 0].map((position) =>
        insertAttachment({
          recordType: "classified_ad",
          recordId: adId,
          name: "photos",
          createdById: posterId,
          position,
        }),
      ),
    );
    await report(adId, await insertTestUser());

    const [item] = await getReportedClassifiedAds(db);

    expect(item.images.map((i) => i.id)).toEqual([first.id, second.id]);
  });

  it("shows whether the poster's posting or account is suspended", async () => {
    const suspended = await insertAd("Posting suspended");
    const banned = await insertAd("Account suspended");
    const reporterId = await insertTestUser();
    await report(suspended.adId, reporterId);
    await report(banned.adId, reporterId);
    await restrictUser(suspended.posterId, "classifieds", null);
    await db
      .update(user)
      .set({ banned: true })
      .where(eq(user.id, banned.posterId));

    const items = await getReportedClassifiedAds(db);
    const byTitle = Object.fromEntries(items.map((i) => [i.title, i.poster]));

    expect(byTitle["Posting suspended"]).toMatchObject({
      postingSuspended: true,
      banned: false,
    });
    expect(byTitle["Account suspended"]).toMatchObject({
      postingSuspended: false,
      banned: true,
    });
  });

  it("isn't thrown off by the poster's messaging being restricted", async () => {
    const { adId, posterId } = await insertAd();
    await report(adId, await insertTestUser());
    await restrictUser(posterId, "messaging", null);
    const [item] = await getReportedClassifiedAds(db);
    expect(item.poster.postingSuspended).toBe(false);
  });
});

describe("dismissClassifiedAdReports", () => {
  it("takes the ad out of the queue without touching it", async () => {
    const { adId } = await insertAd();
    await report(adId, await insertTestUser());

    await dismissClassifiedAdReports(adId, db);

    expect(await getReportedClassifiedAds(db)).toEqual([]);
    expect(await db.select().from(classifiedAds)).toHaveLength(1);
  });
});

describe("deleteClassifiedAd", () => {
  it("removes the ad and its reports", async () => {
    const { adId } = await insertAd();
    await report(adId, await insertTestUser());

    await deleteClassifiedAd(adId, db);

    expect(await db.select().from(classifiedAds)).toHaveLength(0);
    expect(await db.select().from(reports)).toHaveLength(0);
    expect(await getReportedClassifiedAds(db)).toEqual([]);
  });

  it("deletes the ad's photos and their stored files", async () => {
    const { adId, posterId } = await insertAd();
    await Promise.all(
      [0, 1].map((position) =>
        insertAttachment({
          recordType: "classified_ad",
          recordId: adId,
          name: "photos",
          createdById: posterId,
          position,
        }),
      ),
    );
    const kept = await insertAttachment({
      recordType: "classified_ad",
      recordId: adId + 1000,
      name: "photos",
      createdById: posterId,
    });
    await deleteClassifiedAd(adId, db);

    expect((await db.select().from(attachments)).map((a) => a.id)).toEqual([
      kept.id,
    ]);
    expect(await db.select().from(blobs)).toHaveLength(1);
    // only the deleted ad's files left the bucket
    expect([...fileStore.objects.keys()]).toEqual([kept.blob.key]);
  });

  it("keeps a conversation about the ad, unlinked", async () => {
    const { adId, posterId } = await insertAd();
    const responder = await insertTestUser();
    const started = await startConversationWithMessage(
      responder,
      posterId,
      "Hi",
      { classifiedAdId: adId },
    );
    if ("error" in started) throw new Error(started.error);

    await deleteClassifiedAd(adId, db);

    const [conversation] = await db
      .select()
      .from(conversations)
      .where(eq(conversations.id, started.conversationId));
    expect(conversation.classifiedAdId).toBeNull();
  });
});
