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
import * as repo from "~/lib/repositories/notificationOverrides.server";
import { addUsers } from "./messagingFixtures";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

describe("notificationOverrides repository", () => {
  it("reads and removes one user's overrides", async () => {
    await addUsers("ann", "bob");
    await repo.insertOverrides(db, [
      { userId: "ann", notificationType: "new_event", enabled: true },
      { userId: "ann", notificationType: "new_message", enabled: false },
      { userId: "bob", notificationType: "new_event", enabled: false },
    ]);

    expect(await repo.findOverride(db, "ann", "new_event")).toMatchObject({
      enabled: true,
    });
    expect(await repo.listUserIdsOptedIn(db, "new_event")).toEqual([
      { id: "ann" },
    ]);

    await repo.deleteOverride(db, "ann", "new_event");
    expect(await repo.listOverridesOfUser(db, "ann")).toHaveLength(1);
    await repo.deleteOverridesOfUser(db, "ann");
    expect(await repo.listOverridesOfUser(db, "ann")).toEqual([]);
    expect(await repo.listOverridesOfUser(db, "bob")).toHaveLength(1);
  });
});
