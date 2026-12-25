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
import * as repo from "~/lib/repositories/conversationParticipants.server";
import { seedMessaging } from "./messagingFixtures";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

describe("conversationParticipants repository", () => {
  it("finds participants and matches conversations by membership", async () => {
    const s = await seedMessaging();
    const id = s.conversationId;
    const match = { conversationId: id };

    expect((await repo.findParticipant(db, id, "ann"))?.id).toBe(s.annId);
    expect(await repo.listParticipants(db, id)).toHaveLength(2);
    expect(await repo.listParticipantUserIdsExcept(db, id, "ann")).toEqual([
      { userId: "bob" },
    ]);
    expect(await repo.listConversationIdsOfUser(db, "ann")).toEqual([match]);
    expect(
      await repo.listConversationIdsOfUserAboutAd(db, "ann", s.adId),
    ).toEqual([match]);
    expect(
      await repo.listConversationIdsOfUserAboutAd(db, "ann", null),
    ).toEqual([]);
    expect(
      await repo.findConversationWithExactly(db, [id], ["ann", "bob"]),
    ).toEqual(match);
    expect(
      await repo.findConversationWithExactly(db, [id], ["ann"]),
    ).toBeUndefined();
    expect(
      await repo.listOtherParticipantsWithNames(db, [id], "ann"),
    ).toMatchObject([{ user: { name: "bob" } }]);
    expect(
      (await repo.listParticipantsWithMessages(db, id)).flatMap(
        (p) => p.messages,
      ),
    ).toHaveLength(1);
    expect(await repo.listParticipantsForModeration(db, [id])).toHaveLength(2);
  });
});
