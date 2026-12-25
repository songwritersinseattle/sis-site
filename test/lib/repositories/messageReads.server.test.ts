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
import * as repo from "~/lib/repositories/messageReads.server";
import { seedMessaging } from "./messagingFixtures";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

describe("messageReads repository", () => {
  it("records a read per participant", async () => {
    const s = await seedMessaging();

    await repo.insertReads(db, [
      { messageId: s.messageId, participantId: s.annId },
    ]);

    expect(await repo.findRead(db, s.messageId, s.annId)).toBeDefined();
    expect(await repo.findRead(db, s.messageId, s.bobId)).toBeUndefined();
  });
});
