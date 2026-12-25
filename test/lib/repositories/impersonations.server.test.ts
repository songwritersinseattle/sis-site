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
import * as repo from "~/lib/repositories/impersonations.server";
import { impersonations } from "~/lib/db/schema";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

const first = new Date("2030-01-01T00:00:00Z");
const later = new Date("2030-01-02T00:00:00Z");

describe("impersonations repository", () => {
  it("ends an open impersonation only once", async () => {
    await repo.insertImpersonation(db, {
      sessionId: "s",
      adminUserId: "ann",
      targetUserId: "bob",
      expiresAt: later,
    });

    await repo.endOpenImpersonation(db, "s", first);
    await repo.endOpenImpersonation(db, "s", later);

    expect(await db.select().from(impersonations)).toMatchObject([
      { endedAt: first },
    ]);
  });
});
