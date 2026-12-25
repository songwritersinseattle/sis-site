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
import { seriesScheduleHistory } from "~/lib/db/schema";
import { insertScheduleHistory } from "~/lib/repositories/seriesScheduleHistory.server";
import { seedEventSetup } from "./eventSetupFixtures";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

describe("seriesScheduleHistory repository", () => {
  it("records a schedule change", async () => {
    const { seriesId } = await seedEventSetup();

    await insertScheduleHistory(db, {
      seriesId,
      rrule: "FREQ=WEEKLY",
      changedBy: "ann",
    });

    expect(await db.select().from(seriesScheduleHistory)).toMatchObject([
      { seriesId, rrule: "FREQ=WEEKLY", changedBy: "ann" },
    ]);
  });
});
