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
import * as repo from "~/lib/repositories/conversations.server";
import { seedMessaging } from "./messagingFixtures";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

describe("conversations repository", () => {
  it("finds the ad a conversation is about", async () => {
    const s = await seedMessaging();
    const general = await repo.insertConversation(db, {
      classifiedAdId: null,
    });

    expect(
      (await repo.findConversationWithAd(db, s.conversationId))?.classifiedAd
        ?.category.name,
    ).toBe("Test gear");
    expect(
      await repo.listAdsOfConversations(db, [s.conversationId, general.id]),
    ).toEqual([
      { conversationId: s.conversationId, adId: s.adId, title: "Amp" },
    ]);
  });
});
