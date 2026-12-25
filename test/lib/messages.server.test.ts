import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { and, eq } from "drizzle-orm";
import { insertAttachment } from "~/test/attachments";
import {
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  stubDbTransactions,
  db,
} from "~/test/db";
import {
  user,
  classifiedAds,
  classifiedCategories,
  conversations,
  conversationParticipants,
  messages,
  messageReads,
} from "~/lib/db/schema";
import {
  findConversationWithParticipants,
  startConversationWithMessage,
  getConversationsForUser,
  getUnreadConversationCountForUser,
  getConversationForParticipant,
  sendMessageToConversation,
  markConversationRead,
} from "~/lib/messages.server";
import { defineAbilitiesFor } from "~/lib/abilities";

// What the route hands in: a signed-in member with no special roles.
const memberAbility = (id: string) => defineAbilitiesFor({ id, roles: [] });

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

async function insertUsers(ids: string[]) {
  await db
    .insert(user)
    .values(ids.map((id) => ({ id, name: id, email: `${id}@example.com` })));
}

describe("startConversationWithMessage", () => {
  it("creates a new conversation with both participants and the message", async () => {
    await insertUsers(["u1", "u2"]);

    const result = await startConversationWithMessage("u1", "u2", "Hi there");
    if ("error" in result) throw new Error(result.error);

    const participants = await db
      .select({ userId: conversationParticipants.userId })
      .from(conversationParticipants)
      .where(
        eq(conversationParticipants.conversationId, result.conversationId),
      );
    expect(participants.map((p) => p.userId).sort()).toEqual(["u1", "u2"]);

    const [message] = await db
      .select({ body: messages.body })
      .from(messages)
      .where(eq(messages.id, result.messageId));
    expect(message.body).toBe("Hi there");
  });

  it("reuses an existing two-party conversation instead of creating a duplicate", async () => {
    await insertUsers(["u1", "u2"]);

    const first = await startConversationWithMessage("u1", "u2", "First");
    if ("error" in first) throw new Error(first.error);
    const second = await startConversationWithMessage("u2", "u1", "Second");
    if ("error" in second) throw new Error(second.error);

    expect(second.conversationId).toBe(first.conversationId);

    const participants = await db
      .select()
      .from(conversationParticipants)
      .where(eq(conversationParticipants.conversationId, first.conversationId));
    expect(participants).toHaveLength(2);
  });

  it("doesn't reuse a conversation whose participants are a superset of the pair", async () => {
    await insertUsers(["u1", "u2", "u3"]);

    // A pre-existing three-way conversation containing u1 and u2 (plus u3)
    // — not something startConversationWithMessage itself can create today,
    // but the participant-set lookup it relies on needs to tell this apart
    // from an actual two-party u1/u2 conversation rather than treating u1
    // and u2 both being participants as a match.
    const [group] = await db
      .insert(conversations)
      .values({})
      .returning({ id: conversations.id });
    await db.insert(conversationParticipants).values([
      { conversationId: group.id, userId: "u1" },
      { conversationId: group.id, userId: "u2" },
      { conversationId: group.id, userId: "u3" },
    ]);

    const result = await startConversationWithMessage("u1", "u2", "Hi");
    if ("error" in result) throw new Error(result.error);

    expect(result.conversationId).not.toBe(group.id);
    const participants = await db
      .select({ userId: conversationParticipants.userId })
      .from(conversationParticipants)
      .where(
        eq(conversationParticipants.conversationId, result.conversationId),
      );
    expect(participants.map((p) => p.userId).sort()).toEqual(["u1", "u2"]);
  });

  it("rejects an empty message", async () => {
    await insertUsers(["u1", "u2"]);

    const result = await startConversationWithMessage("u1", "u2", "   ");
    expect(result).toEqual({ error: "Message can't be empty" });
  });

  it("rejects messaging yourself", async () => {
    await insertUsers(["u1"]);

    const result = await startConversationWithMessage("u1", "u1", "Hi");
    expect(result).toEqual({ error: "You can't message yourself" });
  });
});

describe("getConversationsForUser", () => {
  it("returns an empty array when the user has no conversations", async () => {
    await insertUsers(["u1"]);

    const result = await getConversationsForUser("u1");
    expect(result).toEqual([]);
  });

  it("returns the other participant, last message, and unread status for the recipient", async () => {
    await insertUsers(["u1", "u2"]);
    const started = await startConversationWithMessage("u1", "u2", "Hi there");
    if ("error" in started) throw new Error(started.error);

    const result = await getConversationsForUser("u2");
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      conversationId: started.conversationId,
      otherParticipants: [{ userId: "u1", name: "u1", image: null }],
      lastMessage: { body: "Hi there", senderIsSelf: false },
      hasUnread: true,
    });
  });

  it("doesn't mark a conversation unread for the sender of its last message", async () => {
    await insertUsers(["u1", "u2"]);
    const started = await startConversationWithMessage("u1", "u2", "Hi there");
    if ("error" in started) throw new Error(started.error);

    const result = await getConversationsForUser("u1");
    expect(result[0].hasUnread).toBe(false);
    expect(result[0].lastMessage?.senderIsSelf).toBe(true);
  });

  it("clears the unread flag once the recipient has read the message", async () => {
    await insertUsers(["u1", "u2"]);
    const started = await startConversationWithMessage("u1", "u2", "Hi there");
    if ("error" in started) throw new Error(started.error);

    const [recipientParticipant] = await db
      .select({ id: conversationParticipants.id })
      .from(conversationParticipants)
      .where(
        and(
          eq(conversationParticipants.conversationId, started.conversationId),
          eq(conversationParticipants.userId, "u2"),
        ),
      );
    await db.insert(messageReads).values({
      messageId: started.messageId,
      participantId: recipientParticipant.id,
    });

    const result = await getConversationsForUser("u2");
    expect(result[0].hasUnread).toBe(false);
  });

  it("orders conversations by their most recent message, newest first", async () => {
    await insertUsers(["u1", "u2", "u3"]);
    const older = await startConversationWithMessage("u1", "u2", "Older");
    if ("error" in older) throw new Error(older.error);
    const newer = await startConversationWithMessage("u1", "u3", "Newer");
    if ("error" in newer) throw new Error(newer.error);

    // Force explicit, unambiguous ordering rather than relying on the two
    // inserts happening in different milliseconds.
    await db
      .update(messages)
      .set({ createdAt: new Date("2020-01-01T00:00:00Z") })
      .where(eq(messages.id, older.messageId));
    await db
      .update(messages)
      .set({ createdAt: new Date("2020-01-02T00:00:00Z") })
      .where(eq(messages.id, newer.messageId));

    const result = await getConversationsForUser("u1");
    expect(result.map((c) => c.conversationId)).toEqual([
      newer.conversationId,
      older.conversationId,
    ]);
  });
});

describe("getUnreadConversationCountForUser", () => {
  it("returns 0 for a user with no conversations", async () => {
    await insertUsers(["u1"]);

    expect(await getUnreadConversationCountForUser("u1")).toBe(0);
  });

  it("counts a conversation with an unread message from someone else", async () => {
    await insertUsers(["u1", "u2"]);
    const started = await startConversationWithMessage("u1", "u2", "Hi");
    if ("error" in started) throw new Error(started.error);

    expect(await getUnreadConversationCountForUser("u2")).toBe(1);
  });

  it("doesn't count a conversation whose last message the user sent themselves", async () => {
    await insertUsers(["u1", "u2"]);
    const started = await startConversationWithMessage("u1", "u2", "Hi");
    if ("error" in started) throw new Error(started.error);

    expect(await getUnreadConversationCountForUser("u1")).toBe(0);
  });

  it("doesn't count a conversation once its messages are marked read", async () => {
    await insertUsers(["u1", "u2"]);
    const started = await startConversationWithMessage("u1", "u2", "Hi");
    if ("error" in started) throw new Error(started.error);

    const [recipientParticipant] = await db
      .select({ id: conversationParticipants.id })
      .from(conversationParticipants)
      .where(
        and(
          eq(conversationParticipants.conversationId, started.conversationId),
          eq(conversationParticipants.userId, "u2"),
        ),
      );
    await db.insert(messageReads).values({
      messageId: started.messageId,
      participantId: recipientParticipant.id,
    });

    expect(await getUnreadConversationCountForUser("u2")).toBe(0);
  });

  it("counts multiple unread messages in one conversation as a single conversation", async () => {
    await insertUsers(["u1", "u2"]);
    const started = await startConversationWithMessage("u1", "u2", "Hi");
    if ("error" in started) throw new Error(started.error);
    const second = await startConversationWithMessage("u1", "u2", "Again");
    if ("error" in second) throw new Error(second.error);

    expect(await getUnreadConversationCountForUser("u2")).toBe(1);
  });

  it("counts multiple conversations with unread messages separately", async () => {
    await insertUsers(["u1", "u2", "u3"]);
    const first = await startConversationWithMessage("u1", "u2", "Hi");
    if ("error" in first) throw new Error(first.error);
    const second = await startConversationWithMessage("u3", "u2", "Hey");
    if ("error" in second) throw new Error(second.error);

    expect(await getUnreadConversationCountForUser("u2")).toBe(2);
  });
});

describe("getConversationForParticipant", () => {
  it("returns null for a user who isn't a participant", async () => {
    await insertUsers(["u1", "u2", "u3"]);
    const started = await startConversationWithMessage("u1", "u2", "Hi");
    if ("error" in started) throw new Error(started.error);

    expect(
      await getConversationForParticipant(
        started.conversationId,
        "u3",
        memberAbility("u3"),
      ),
    ).toBeNull();
  });

  it("returns the other participant and messages in chronological order", async () => {
    await insertUsers(["u1", "u2"]);
    const started = await startConversationWithMessage("u1", "u2", "First");
    if ("error" in started) throw new Error(started.error);
    const sendResult = await sendMessageToConversation(
      started.conversationId,
      "u2",
      memberAbility("u2"),
      "Second",
    );
    if ("error" in sendResult) throw new Error(sendResult.error);

    const result = await getConversationForParticipant(
      started.conversationId,
      "u1",
      memberAbility("u1"),
    );

    expect(result?.otherParticipants).toEqual([
      { userId: "u2", name: "u2", image: null },
    ]);
    expect(result?.messages).toMatchObject([
      { body: "First", senderIsSelf: true },
      { body: "Second", senderIsSelf: false },
    ]);
  });
});

describe("who may read and reply in a conversation", () => {
  async function thread() {
    await insertUsers(["u1", "u2", "u3"]);
    const started = await startConversationWithMessage("u1", "u2", "Hi");
    if ("error" in started) throw new Error(started.error);
    return started.conversationId;
  }

  it("keeps a superadmin out, since a conversation is its participants'", async () => {
    const conversationId = await thread();
    const admin = defineAbilitiesFor({ id: "u3", roles: ["superadmin"] });

    expect(
      await getConversationForParticipant(conversationId, "u3", admin),
    ).toBeNull();
    expect(
      await sendMessageToConversation(conversationId, "u3", admin, "Hello"),
    ).toEqual({ error: "You're not a participant in this conversation" });
  });

  it("refuses a participant's id paired with someone else's ability", async () => {
    const conversationId = await thread();

    expect(
      await getConversationForParticipant(
        conversationId,
        "u1",
        memberAbility("u3"),
      ),
    ).toBeNull();
    expect(
      await sendMessageToConversation(
        conversationId,
        "u1",
        memberAbility("u3"),
        "Spoofed",
      ),
    ).toEqual({ error: "You're not a participant in this conversation" });
  });

  it("doesn't reveal a conversation that doesn't exist", async () => {
    await insertUsers(["u1"]);

    expect(
      await getConversationForParticipant(999999, "u1", memberAbility("u1")),
    ).toBeNull();
  });
});

describe("sendMessageToConversation", () => {
  it("adds a message to an existing conversation", async () => {
    await insertUsers(["u1", "u2"]);
    const started = await startConversationWithMessage("u1", "u2", "Hi");
    if ("error" in started) throw new Error(started.error);

    const result = await sendMessageToConversation(
      started.conversationId,
      "u2",
      memberAbility("u2"),
      "Hi back",
    );
    if ("error" in result) throw new Error(result.error);

    const conversation = await getConversationForParticipant(
      started.conversationId,
      "u1",
      memberAbility("u1"),
    );
    expect(conversation?.messages.map((m) => m.body)).toEqual([
      "Hi",
      "Hi back",
    ]);
  });

  it("rejects an empty message", async () => {
    await insertUsers(["u1", "u2"]);
    const started = await startConversationWithMessage("u1", "u2", "Hi");
    if ("error" in started) throw new Error(started.error);

    const result = await sendMessageToConversation(
      started.conversationId,
      "u2",
      memberAbility("u2"),
      "   ",
    );
    expect(result).toEqual({ error: "Message can't be empty" });
  });

  it("rejects a sender who isn't a participant", async () => {
    await insertUsers(["u1", "u2", "u3"]);
    const started = await startConversationWithMessage("u1", "u2", "Hi");
    if ("error" in started) throw new Error(started.error);

    const result = await sendMessageToConversation(
      started.conversationId,
      "u3",
      memberAbility("u3"),
      "Hi",
    );
    expect(result).toEqual({
      error: "You're not a participant in this conversation",
    });
  });
});

describe("markConversationRead", () => {
  it("clears unread status for the reader without affecting the sender", async () => {
    await insertUsers(["u1", "u2"]);
    const started = await startConversationWithMessage("u1", "u2", "Hi");
    if ("error" in started) throw new Error(started.error);

    await markConversationRead(
      started.conversationId,
      "u2",
      memberAbility("u2"),
    );

    expect(await getUnreadConversationCountForUser("u2")).toBe(0);
  });

  it("doesn't create a read receipt for the sender's own message", async () => {
    await insertUsers(["u1", "u2"]);
    const started = await startConversationWithMessage("u1", "u2", "Hi");
    if ("error" in started) throw new Error(started.error);

    await markConversationRead(
      started.conversationId,
      "u1",
      memberAbility("u1"),
    );

    const [senderParticipant] = await db
      .select({ id: conversationParticipants.id })
      .from(conversationParticipants)
      .where(
        and(
          eq(conversationParticipants.conversationId, started.conversationId),
          eq(conversationParticipants.userId, "u1"),
        ),
      );
    const reads = await db
      .select()
      .from(messageReads)
      .where(eq(messageReads.participantId, senderParticipant.id));
    expect(reads).toHaveLength(0);
  });

  it("is a no-op for a user who isn't a participant", async () => {
    await insertUsers(["u1", "u2", "u3"]);
    const started = await startConversationWithMessage("u1", "u2", "Hi");
    if ("error" in started) throw new Error(started.error);

    await expect(
      markConversationRead(started.conversationId, "u3", memberAbility("u3")),
    ).resolves.toBeUndefined();
  });

  it("is idempotent when called more than once", async () => {
    await insertUsers(["u1", "u2"]);
    const started = await startConversationWithMessage("u1", "u2", "Hi");
    if ("error" in started) throw new Error(started.error);

    await markConversationRead(
      started.conversationId,
      "u2",
      memberAbility("u2"),
    );
    await markConversationRead(
      started.conversationId,
      "u2",
      memberAbility("u2"),
    );

    expect(await getUnreadConversationCountForUser("u2")).toBe(0);
  });
});

describe("conversations about a classified ad", () => {
  async function insertAd(posterId: string, title = "Wanted: bass") {
    const [category] = await db
      .insert(classifiedCategories)
      .values({ name: `Gear ${title}` })
      .returning({ id: classifiedCategories.id });
    const [ad] = await db
      .insert(classifiedAds)
      .values({ posterId, categoryId: category.id, title, description: "x" })
      .returning({ id: classifiedAds.id });
    return ad.id;
  }

  it("keeps a separate thread per ad, apart from the general one", async () => {
    await insertUsers(["u1", "u2"]);
    const adA = await insertAd("u2", "Ad A");
    const adB = await insertAd("u2", "Ad B");

    const general = await startConversationWithMessage("u1", "u2", "Hi");
    const a = await startConversationWithMessage("u1", "u2", "About A", {
      classifiedAdId: adA,
    });
    const b = await startConversationWithMessage("u1", "u2", "About B", {
      classifiedAdId: adB,
    });
    const aAgain = await startConversationWithMessage("u2", "u1", "Reply A", {
      classifiedAdId: adA,
    });
    if ("error" in general || "error" in a || "error" in b || "error" in aAgain)
      throw new Error("start failed");

    expect(
      new Set([general.conversationId, a.conversationId, b.conversationId])
        .size,
    ).toBe(3);
    expect(aAgain.conversationId).toBe(a.conversationId);
    expect(await findConversationWithParticipants(["u1", "u2"])).toBe(
      general.conversationId,
    );
    expect(
      await findConversationWithParticipants(["u1", "u2"], {
        classifiedAdId: adB,
      }),
    ).toBe(b.conversationId);
  });

  it("an ad thread isn't mistaken for the general thread", async () => {
    await insertUsers(["u1", "u2"]);
    const adId = await insertAd("u2");
    await startConversationWithMessage("u1", "u2", "About it", {
      classifiedAdId: adId,
    });
    expect(await findConversationWithParticipants(["u1", "u2"])).toBeNull();
  });

  it("names the ad in the inbox and the thread", async () => {
    await insertUsers(["u1", "u2"]);
    const adId = await insertAd("u2");
    const started = await startConversationWithMessage("u1", "u2", "Hi", {
      classifiedAdId: adId,
    });
    if ("error" in started) throw new Error(started.error);

    const [summary] = await getConversationsForUser("u2");
    expect(summary.classifiedAd).toEqual({ id: adId, title: "Wanted: bass" });
    const detail = await getConversationForParticipant(
      started.conversationId,
      "u1",
      memberAbility("u1"),
    );
    // The thread gets the whole ad, to show beside the messages.
    expect(detail?.classifiedAd).toMatchObject({
      id: adId,
      title: "Wanted: bass",
      description: "x",
      status: "open",
      categoryName: "Gear Wanted: bass",
    });
    expect(detail?.classifiedAd?.createdAt).toBeInstanceOf(Date);
    expect(detail?.classifiedAd?.images).toEqual([]);

    const photo = await insertAttachment({
      recordType: "classified_ad",
      recordId: adId,
      name: "photos",
      createdById: "u2",
    });
    const withPhoto = await getConversationForParticipant(
      started.conversationId,
      "u1",
      memberAbility("u1"),
    );
    expect(withPhoto?.classifiedAd?.images).toMatchObject([
      { id: photo.id, url: expect.stringContaining(photo.blob.key) },
    ]);
  });

  it("has no ad on a general conversation", async () => {
    await insertUsers(["u1", "u2"]);
    const started = await startConversationWithMessage("u1", "u2", "Hi");
    if ("error" in started) throw new Error(started.error);
    const detail = await getConversationForParticipant(
      started.conversationId,
      "u1",
      memberAbility("u1"),
    );
    expect(detail?.classifiedAd).toBeNull();
    expect((await getConversationsForUser("u1"))[0].classifiedAd).toBeNull();
  });

  it("keeps the thread, unlinked, if the ad is deleted", async () => {
    await insertUsers(["u1", "u2"]);
    const adId = await insertAd("u2");
    const started = await startConversationWithMessage("u1", "u2", "Hi", {
      classifiedAdId: adId,
    });
    if ("error" in started) throw new Error(started.error);

    await db.delete(classifiedAds).where(eq(classifiedAds.id, adId));

    const detail = await getConversationForParticipant(
      started.conversationId,
      "u1",
      memberAbility("u1"),
    );
    expect(detail?.messages).toHaveLength(1);
    expect(detail?.classifiedAd).toBeNull();
  });
});
