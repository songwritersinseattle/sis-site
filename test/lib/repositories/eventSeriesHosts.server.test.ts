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
import * as repo from "~/lib/repositories/eventSeriesHosts.server";
import { seedEventSetup } from "./eventSetupFixtures";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

describe("eventSeriesHosts repository", () => {
  it("adds, finds and removes series hosts", async () => {
    const { seriesId } = await seedEventSetup();

    await repo.insertSeriesHost(db, { seriesId, userId: "ann" });
    await repo.insertSeriesHost(db, { seriesId, userId: "bob" });
    expect(
      (await repo.listHostsOfSeries(db, seriesId)).map((h) => h.user.name),
    ).toEqual(["ann", "bob"]);

    await repo.deleteSeriesHost(db, seriesId, "bob");
    expect(await repo.findSeriesHost(db, seriesId, "ann")).toBeDefined();
    expect(await repo.findSeriesHost(db, seriesId, "bob")).toBeUndefined();
    expect(await repo.findAnySeriesHostingOfUser(db, "bob")).toBeUndefined();
  });
});
