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
import * as repo from "~/lib/repositories/eventHosts.server";
import { seedEventSetup } from "./eventSetupFixtures";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

describe("eventHosts repository", () => {
  it("adds, finds and removes hosts per event", async () => {
    const { eventId, otherEventId } = await seedEventSetup();

    await repo.insertEventHost(db, { eventId, userId: "ann" });
    await repo.insertEventHostsIfAbsent(db, [
      { eventId, userId: "ann" },
      { eventId, userId: "bob" },
    ]);
    await repo.insertEventHost(db, { eventId: otherEventId, userId: "bob" });

    expect(
      (await repo.listHostsOfEvent(db, eventId)).map((h) => h.user.name),
    ).toEqual(["ann", "bob"]);
    expect(await repo.listHostNames(db, [otherEventId])).toEqual([
      { eventId: otherEventId, name: "bob" },
    ]);

    await repo.deleteEventHost(db, eventId, "bob");
    expect(await repo.findEventHost(db, eventId, "bob")).toBeUndefined();
    expect(await repo.findEventHost(db, otherEventId, "bob")).toBeDefined();
    expect(await repo.findAnyEventHostingOfUser(db, "ann")).toBeDefined();
  });
});
