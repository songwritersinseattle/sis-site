import {
  afterEach,
  beforeAll,
  afterAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import { recordingProducer } from "~/test/jobs";
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";
import { conversationParticipants, conversations, user } from "~/lib/db/schema";
import { enqueueNewMessageNotifications } from "~/lib/messageNotifications.server";

const { perform, watch, queued } = recordingProducer();

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

beforeEach(() => {
  perform.mockClear();
});

async function insertTwoPartyConversation() {
  await db.insert(user).values([
    { id: "sender", name: "Sam", email: "sam@example.com" },
    { id: "recipient", name: "Ruby", email: "ruby@example.com" },
  ]);
  const [conversation] = await db
    .insert(conversations)
    .values({})
    .returning({ id: conversations.id });
  await db.insert(conversationParticipants).values([
    { conversationId: conversation.id, userId: "sender" },
    { conversationId: conversation.id, userId: "recipient" },
  ]);
  return conversation.id;
}

describe("enqueueNewMessageNotifications", () => {
  it("performs one job per other participant, excluding the sender", async () => {
    const conversationId = await insertTwoPartyConversation();

    await watch(() =>
      enqueueNewMessageNotifications(conversationId, 1, "sender"),
    );

    expect(queued()).toEqual([
      {
        jobName: "sendNewMessageNotification",
        payload: {
          conversationId,
          messageId: 1,
          recipientUserId: "recipient",
        },
      },
    ]);
  });

  it("performs nothing when there are no other participants", async () => {
    await db
      .insert(user)
      .values({ id: "sender", name: "Sam", email: "sam@example.com" });
    const [conversation] = await db
      .insert(conversations)
      .values({})
      .returning({ id: conversations.id });
    await db
      .insert(conversationParticipants)
      .values({ conversationId: conversation.id, userId: "sender" });

    await watch(() =>
      enqueueNewMessageNotifications(conversation.id, 1, "sender"),
    );

    expect(queued()).toEqual([]);
  });
});
