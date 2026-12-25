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
import * as repo from "~/lib/repositories/seriesTierDefaults.server";
import { seedEventSetup } from "./eventSetupFixtures";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

describe("seriesTierDefaults repository", () => {
  it("upserts one column without clearing the other", async () => {
    const s = await seedEventSetup();
    const { seriesId, attendee } = s;

    await repo.upsertSeriesTierDefault(db, seriesId, attendee, {
      defaultCapacity: 20,
    });
    await repo.upsertSeriesTierDefault(db, seriesId, attendee, {
      defaultPrice: 500,
    });

    expect(
      await repo.findSeriesTierDefault(db, seriesId, attendee),
    ).toMatchObject({ defaultCapacity: 20, defaultPrice: 500 });
    expect(await repo.listDefaultsOfSeries(db, seriesId)).toHaveLength(1);
    expect(
      await repo.listSeriesTierDefaults(db, [seriesId], [s.performer]),
    ).toEqual([]);
  });
});
