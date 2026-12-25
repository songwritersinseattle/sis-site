import {
  afterEach,
  beforeAll,
  afterAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";
import { conversationParticipants, conversations, user } from "~/lib/db/schema";
import { enqueueNewMessageNotifications } from "~/lib/messageNotifications.server";

const { performMock } = vi.hoisted(() => ({
  performMock: vi.fn<(payload: unknown) => Promise<void>>(),
}));

vi.mock("~/jobs/sendNewMessageNotification", () => ({
  sendNewMessageNotificationJob: { perform: performMock },
}));

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

beforeEach(() => {
  performMock.mockClear();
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

    await enqueueNewMessageNotifications(conversationId, 1, "sender");

    expect(performMock).toHaveBeenCalledTimes(1);
    expect(performMock).toHaveBeenCalledWith({
      conversationId,
      messageId: 1,
      recipientUserId: "recipient",
    });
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

    await enqueueNewMessageNotifications(conversation.id, 1, "sender");

    expect(performMock).not.toHaveBeenCalled();
  });
});
