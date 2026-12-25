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
import * as repo from "~/lib/repositories/messages.server";
import { seedMessaging } from "./messagingFixtures";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

describe("messages repository", () => {
  it("reads a thread and tracks what is unread for the other side", async () => {
    const s = await seedMessaging();
    const id = s.conversationId;
    const context = { id: s.messageId, conversationId: id };

    expect(
      (await repo.findMessageWithSender(db, s.messageId))?.sender.user?.name,
    ).toBe("bob");
    expect(await repo.findMessageContext(db, s.messageId)).toEqual({
      ...context,
      senderUserId: "bob",
    });
    expect(await repo.listMessageConversationIds(db, [s.messageId])).toEqual([
      context,
    ]);
    expect(await repo.listThreadMessages(db, [id])).toMatchObject([
      { senderName: "bob" },
    ]);
    expect(await repo.listLastMessages(db, [id])).toMatchObject([
      { body: "Still for sale?" },
    ]);
    expect(await repo.listUnreadConversationIds(db, "ann")).toEqual([
      { conversationId: id },
    ]);
    expect(await repo.listUnreadConversationIds(db, "bob")).toEqual([]);
    expect(await repo.listUnreadMessageIds(db, id, "ann", s.annId)).toEqual([
      { id: s.messageId },
    ]);

    await repo.deleteMessage(db, s.messageId);
    expect(await repo.listThreadMessages(db, [id])).toEqual([]);
  });
});
