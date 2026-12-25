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
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";
import {
  eventCategories,
  eventSeries,
  events,
  eventTierFields,
  registrationTiers,
  conversations,
  conversationParticipants,
  messages,
  messageReads,
  user,
} from "~/lib/db/schema";
import { eventTimes } from "~/test/events";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

const eventDefaults = {
  originalDate: "2026-09-15",
  ...eventTimes({ date: "2026-09-15" }),
};

async function fixtures() {
  const [category] = await db
    .insert(eventCategories)
    .values({ name: "Workshop", slug: "workshop" })
    .returning({ id: eventCategories.id });
  const [series] = await db
    .insert(eventSeries)
    .values({
      name: "Monthly Workshop",
      categoryId: category.id,
      startTime: "19:00",
      endTime: "21:00",
    })
    .returning({ id: eventSeries.id });
  return { categoryId: category.id, seriesId: series.id };
}

/**
 * Drizzle wraps a failed statement in its own "Failed query: …" error and
 * hangs the driver's error off `cause`, so the constraint name that proves
 * *which* rule rejected the write is one level down.
 */
async function expectCheckViolation(query: Promise<unknown>) {
  await expect(query).rejects.toMatchObject({
    cause: expect.objectContaining({
      message: expect.stringContaining("events_series_xor_category"),
    }),
  });
}

// The events_series_xor_category check constraint: an event either belongs to
// a series (inheriting its category) or carries its own category, never both
// and never neither, so every event resolves to exactly one category.
describe("events series/category check constraint", () => {
  it("accepts an event that belongs to a series", async () => {
    const { seriesId } = await fixtures();
    await expect(
      db.insert(events).values({ ...eventDefaults, seriesId }),
    ).resolves.toBeDefined();
  });

  it("accepts a standalone event with its own category", async () => {
    const { categoryId } = await fixtures();
    await expect(
      db.insert(events).values({ ...eventDefaults, categoryId }),
    ).resolves.toBeDefined();
  });

  it("rejects an event with both a series and a category", async () => {
    const { seriesId, categoryId } = await fixtures();
    await expectCheckViolation(
      db.insert(events).values({ ...eventDefaults, seriesId, categoryId }),
    );
  });

  it("rejects an event with neither a series nor a category", async () => {
    await expectCheckViolation(db.insert(events).values(eventDefaults));
  });

  it("rejects an update that would leave an event with both", async () => {
    const { seriesId, categoryId } = await fixtures();
    const [event] = await db
      .insert(events)
      .values({ ...eventDefaults, seriesId })
      .returning({ id: events.id });

    await expectCheckViolation(
      db.update(events).set({ categoryId }).where(eq(events.id, event.id)),
    );
  });
});

async function insertUsers(ids: string[]) {
  await db
    .insert(user)
    .values(ids.map((id) => ({ id, name: id, email: `${id}@example.com` })));
}

async function insertConversation(userIds: string[]) {
  const [conversation] = await db
    .insert(conversations)
    .values({})
    .returning({ id: conversations.id });
  const participants = await db
    .insert(conversationParticipants)
    .values(
      userIds.map((userId) => ({ conversationId: conversation.id, userId })),
    )
    .returning({
      id: conversationParticipants.id,
      userId: conversationParticipants.userId,
    });
  return { conversationId: conversation.id, participants };
}

describe("conversations / conversationParticipants / messages", () => {
  it("allows more than two participants in a conversation", async () => {
    await insertUsers(["u1", "u2", "u3"]);
    const { participants } = await insertConversation(["u1", "u2", "u3"]);
    expect(participants).toHaveLength(3);
  });

  it("rejects the same user joining a conversation twice", async () => {
    await insertUsers(["u1", "u2"]);
    const { conversationId } = await insertConversation(["u1", "u2"]);
    await expect(
      db
        .insert(conversationParticipants)
        .values({ conversationId, userId: "u1" }),
    ).rejects.toMatchObject({
      cause: expect.objectContaining({
        message: expect.stringContaining(
          "conversation_participants_conversationId_userId_unique",
        ),
      }),
    });
  });

  it("recovers a message's conversation and sender through senderParticipantId", async () => {
    await insertUsers(["u1", "u2"]);
    const { participants } = await insertConversation(["u1", "u2"]);
    const senderParticipantId = participants[0].id;

    const [message] = await db
      .insert(messages)
      .values({ senderParticipantId, body: "hello" })
      .returning({ id: messages.id });

    const [row] = await db
      .select({
        conversationId: conversationParticipants.conversationId,
        senderId: conversationParticipants.userId,
      })
      .from(messages)
      .innerJoin(
        conversationParticipants,
        eq(messages.senderParticipantId, conversationParticipants.id),
      )
      .where(eq(messages.id, message.id));

    expect(row.senderId).toBe("u1");
  });
});

describe("messageReads", () => {
  it("lets each other participant in a group conversation read a message independently", async () => {
    await insertUsers(["u1", "u2", "u3"]);
    const { participants } = await insertConversation(["u1", "u2", "u3"]);
    const [sender, reader1, reader2] = participants;

    const [message] = await db
      .insert(messages)
      .values({ senderParticipantId: sender.id, body: "hello" })
      .returning({ id: messages.id });

    await db.insert(messageReads).values([
      { messageId: message.id, participantId: reader1.id },
      { messageId: message.id, participantId: reader2.id },
    ]);

    const reads = await db
      .select({ participantId: messageReads.participantId })
      .from(messageReads)
      .where(eq(messageReads.messageId, message.id));
    expect(reads.map((r) => r.participantId).sort()).toEqual(
      [reader1.id, reader2.id].sort(),
    );
  });

  it("rejects the same participant reading a message twice", async () => {
    await insertUsers(["u1", "u2"]);
    const { participants } = await insertConversation(["u1", "u2"]);
    const [sender, reader] = participants;

    const [message] = await db
      .insert(messages)
      .values({ senderParticipantId: sender.id, body: "hello" })
      .returning({ id: messages.id });

    await db
      .insert(messageReads)
      .values({ messageId: message.id, participantId: reader.id });

    await expect(
      db
        .insert(messageReads)
        .values({ messageId: message.id, participantId: reader.id }),
    ).rejects.toMatchObject({
      cause: expect.objectContaining({
        message: expect.stringContaining(
          "message_reads_messageId_participantId_unique",
        ),
      }),
    });
  });
});

describe("sort order uniqueness", () => {
  it("rejects two tiers at the same position in one category, but not in two", async () => {
    const { categoryId } = await fixtures();
    const [other] = await db
      .insert(eventCategories)
      .values({ name: "Showcase", slug: "showcase" })
      .returning({ id: eventCategories.id });
    const tier = (categoryId: number, slug: string, sortOrder: number) => ({
      categoryId,
      name: slug,
      slug,
      sortOrder,
    });

    await db.insert(registrationTiers).values(tier(categoryId, "a", 0));
    await db.insert(registrationTiers).values(tier(other.id, "a", 0));

    await expect(
      db.insert(registrationTiers).values(tier(categoryId, "b", 0)),
    ).rejects.toMatchObject({
      cause: expect.objectContaining({
        message: expect.stringContaining(
          "registration_tiers_categoryId_sortOrder_unique",
        ),
      }),
    });
  });

  it("rejects two fields at the same position for one event and tier", async () => {
    const { categoryId, seriesId } = await fixtures();
    const [tier] = await db
      .insert(registrationTiers)
      .values({ categoryId, name: "Performer", slug: "performer" })
      .returning({ id: registrationTiers.id });
    const [event] = await db
      .insert(events)
      .values({ seriesId, ...eventDefaults })
      .returning({ id: events.id });
    const field = (slug: string, sortOrder: number) => ({
      eventId: event.id,
      tierId: tier.id,
      slug,
      label: slug,
      sortOrder,
    });

    await db.insert(eventTierFields).values(field("a", 0));

    await expect(
      db.insert(eventTierFields).values(field("b", 0)),
    ).rejects.toMatchObject({
      cause: expect.objectContaining({
        message: expect.stringContaining(
          "event_tier_fields_eventId_tierId_sortOrder_unique",
        ),
      }),
    });
  });
});
