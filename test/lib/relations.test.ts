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
import { classifiedAds, classifiedCategories } from "~/lib/db/schema";
import { startConversationWithMessage } from "~/lib/messages.server";

// What the relations in schema.ts let a query load in one go.

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

async function insertAd(posterId: string) {
  const [category] = await db
    .insert(classifiedCategories)
    .values({ name: "Gear" })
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
  return { adId: ad.id, categoryId: category.id };
}

describe("classified ad relations", () => {
  it("loads an ad's poster and category, and a category's ads", async () => {
    const posterId = await insertTestUser();
    const { adId, categoryId } = await insertAd(posterId);

    const ad = await db.query.classifiedAds.findFirst({
      where: (a, { eq }) => eq(a.id, adId),
      with: { poster: true, category: true },
    });
    expect(ad?.poster.id).toBe(posterId);
    expect(ad?.category.name).toBe("Gear");

    const category = await db.query.classifiedCategories.findFirst({
      where: (c, { eq }) => eq(c.id, categoryId),
      with: { ads: true },
    });
    expect(category?.ads.map((a) => a.id)).toEqual([adId]);
  });
});

describe("messaging relations", () => {
  it("loads a message's sender through to their user, and a conversation's participants and ad", async () => {
    const posterId = await insertTestUser();
    const responderId = await insertTestUser();
    const { adId } = await insertAd(posterId);
    const started = await startConversationWithMessage(
      responderId,
      posterId,
      "Hi",
      { classifiedAdId: adId },
    );
    if ("error" in started) throw new Error(started.error);

    const message = await db.query.messages.findFirst({
      where: (m, { eq }) => eq(m.id, started.messageId),
      with: { sender: { with: { user: true } } },
    });
    expect(message?.sender.user.id).toBe(responderId);

    const conversation = await db.query.conversations.findFirst({
      where: (c, { eq }) => eq(c.id, started.conversationId),
      with: { participants: true, classifiedAd: true },
    });
    expect(conversation?.participants.map((p) => p.userId).sort()).toEqual(
      [posterId, responderId].sort(),
    );
    expect(conversation?.classifiedAd?.id).toBe(adId);
  });

  it("loads a participant's conversation and the messages they sent", async () => {
    const a = await insertTestUser();
    const b = await insertTestUser();
    const started = await startConversationWithMessage(a, b, "Hi");
    if ("error" in started) throw new Error(started.error);

    const participant = await db.query.conversationParticipants.findFirst({
      where: (p, { eq }) => eq(p.userId, a),
      with: { conversation: true, messages: true },
    });

    expect(participant?.conversation.id).toBe(started.conversationId);
    expect(participant?.messages.map((m) => m.id)).toEqual([started.messageId]);
  });

  it("leaves a general conversation without an ad", async () => {
    const a = await insertTestUser();
    const b = await insertTestUser();
    const started = await startConversationWithMessage(a, b, "Hi");
    if ("error" in started) throw new Error(started.error);
    const conversation = await db.query.conversations.findFirst({
      where: (c, { eq }) => eq(c.id, started.conversationId),
      with: { classifiedAd: true },
    });
    expect(conversation?.classifiedAd).toBeNull();
  });
});
