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
import * as repo from "~/lib/repositories/calendarFeedTokens.server";
import { seedEventSetup } from "./eventSetupFixtures";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

describe("calendarFeedTokens repository", () => {
  it("replaces only that user's token", async () => {
    await seedEventSetup();
    await repo.insertFeedToken(db, "ann", "one");
    await repo.insertFeedToken(db, "bob", "other");

    await repo.replaceFeedToken(db, "ann", "two");

    expect((await repo.findFeedTokenOfUser(db, "ann"))?.token).toBe("two");
    expect(await repo.findFeedTokenRow(db, "one")).toBeUndefined();
    expect((await repo.findFeedTokenRow(db, "other"))?.userId).toBe("bob");
  });
});
