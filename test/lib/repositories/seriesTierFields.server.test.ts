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
import * as repo from "~/lib/repositories/seriesTierFields.server";
import { seedEventSetup } from "./eventSetupFixtures";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

const field = (slug: string, sortOrder: number) => ({
  slug,
  label: slug,
  fieldType: "text" as const,
  sortOrder,
});

describe("seriesTierFields repository", () => {
  it("scopes fields to the series and tier", async () => {
    const s = await seedEventSetup();
    const common = { seriesId: s.seriesId, tierId: s.attendee };
    await repo.insertSeriesTierFields(db, [
      { ...common, ...field("b", 1) },
      { ...common, ...field("a", 0) },
      { ...common, tierId: s.performer, ...field("c", 5) },
    ]);

    const rows = await repo.listSeriesTierFields(db, s.seriesId, [s.attendee]);
    expect(rows.map((r) => r.slug)).toEqual(["a", "b"]);
    expect(await repo.listSeriesTierFields(db, -1, [s.attendee])).toEqual([]);
    expect(await repo.listAllFieldsOfSeries(db, s.seriesId)).toHaveLength(3);
    expect(
      await repo.findMaxSeriesTierFieldSortOrder(db, s.seriesId, s.attendee),
    ).toBe(1);

    await repo.deleteSeriesTierField(db, rows[0].id);
    expect(await repo.listAllFieldsOfSeries(db, s.seriesId)).toHaveLength(2);
  });
});
