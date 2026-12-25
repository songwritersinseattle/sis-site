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
import * as repo from "~/lib/repositories/profileLinks.server";
import { addUsers } from "./messagingFixtures";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

describe("profileLinks repository", () => {
  it("keeps one user's links in order", async () => {
    await addUsers("ann");
    await repo.insertLinks(db, [
      { userId: "ann", url: "https://b.example", sortOrder: 1 },
      { userId: "ann", url: "https://a.example", sortOrder: 0 },
    ]);

    expect((await repo.listLinksOfUser(db, "ann")).map((l) => l.url)).toEqual([
      "https://a.example",
      "https://b.example",
    ]);

    await repo.deleteLinksOfUser(db, "ann");
    expect(await repo.listLinksOfUser(db, "ann")).toEqual([]);
  });
});
