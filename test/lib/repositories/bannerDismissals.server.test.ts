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
import * as repo from "~/lib/repositories/bannerDismissals.server";
import { user } from "~/lib/db/schema";
import { insertBanner } from "~/lib/repositories/banners.server";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

const addUser = (id: string) =>
  db.insert(user).values({ id, name: id, email: `${id}@example.com` });

describe("bannerDismissals repository", () => {
  it("records and counts dismissals per banner and user", async () => {
    await addUser("ann");
    const { id } = await insertBanner(db, { body: "hi" });

    await repo.insertDismissal(db, { bannerId: id, userId: "ann" });

    expect(await repo.findDismissal(db, id, "ann")).toBeDefined();
    expect(await repo.findDismissal(db, id, "bob")).toBeUndefined();
    expect(await repo.countDismissalsOfBanner(db, id)).toBe(1);
  });
});
