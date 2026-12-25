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
import * as repo from "~/lib/repositories/contentRevisions.server";
import { user } from "~/lib/db/schema";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

const addUser = (id: string) =>
  db.insert(user).values({ id, name: id, email: `${id}@example.com` });

describe("contentRevisions repository", () => {
  it("returns only the record's own revisions, newest first", async () => {
    await addUser("ann");
    for (const [recordId, title] of [
      [1, "old"],
      [1, "new"],
      [2, "other"],
    ] as const) {
      await repo.insertRevision(db, {
        recordType: "page",
        recordId,
        title,
        body: "",
        authorUserId: "ann",
      });
    }

    const rows = await repo.listRevisionsOfRecord(db, "page", 1);
    expect(rows.map((r) => [r.title, r.authorName])).toEqual([
      ["new", "ann"],
      ["old", "ann"],
    ]);
    expect(
      await repo.findRevisionOfRecord(db, "page", 1, rows[0].id),
    ).toMatchObject({ title: "new" });
    expect(
      await repo.findRevisionOfRecord(db, "page", 2, rows[0].id),
    ).toBeUndefined();
  });
});
