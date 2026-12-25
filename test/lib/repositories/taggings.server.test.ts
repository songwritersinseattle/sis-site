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
import * as repo from "~/lib/repositories/taggings.server";
import { insertTerm } from "~/lib/repositories/terms.server";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

async function seedTerms() {
  const ids = [];
  for (const slug of ["a", "b"]) {
    ids.push((await insertTerm(db, { kind: "tag", slug, name: slug })).id);
  }
  return ids;
}

describe("taggings repository", () => {
  it("adds and removes one post's terms", async () => {
    const [a, b] = await seedTerms();
    await repo.insertPostTaggings(db, 1, [a, b]);
    await repo.insertPostTaggings(db, 2, [a]);

    await repo.deletePostTaggings(db, 1, [a]);
    expect(await repo.listTermIdsOfPost(db, 1)).toEqual([b]);
    await repo.deleteTaggingsOfPost(db, 1);
    expect(await repo.listTermIdsOfPost(db, 1)).toEqual([]);
    expect(await repo.listTermIdsOfPost(db, 2)).toEqual([a]);
  });

  it("merges one term into another without duplicates", async () => {
    const [a, b] = await seedTerms();
    await repo.insertPostTaggings(db, 1, [a, b]);
    await repo.insertPostTaggings(db, 2, [a]);

    await repo.deleteOverlappingPostTaggings(db, a, b);
    await repo.retargetTaggings(db, a, b);

    expect(await repo.listTermIdsOfPost(db, 1)).toEqual([b]);
    expect(await repo.listTermIdsOfPost(db, 2)).toEqual([b]);
  });
});
