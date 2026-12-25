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
import * as repo from "~/lib/repositories/session.server";
import { addUsers } from "./messagingFixtures";
import { session } from "~/lib/db/schema";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

const used = new Date("2030-01-02T00:00:00Z");

describe("session repository", () => {
  it("finds recent activity and signs users out", async () => {
    await addUsers("ann");
    await db.insert(session).values({
      id: "s",
      token: "t",
      userId: "ann",
      expiresAt: new Date("2030-02-01T00:00:00Z"),
      updatedAt: used,
    });

    const before = new Date("2030-01-01T00:00:00Z");
    expect(await repo.findSessionActiveSince(db, "ann", before)).toBeDefined();
    expect(await repo.findSessionActiveSince(db, "ann", used)).toBeUndefined();

    await repo.deleteSessionsOfUsers(db, ["ann"]);
    expect(
      await repo.findSessionActiveSince(db, "ann", before),
    ).toBeUndefined();
  });
});
