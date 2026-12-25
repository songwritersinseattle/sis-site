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
import * as repo from "~/lib/repositories/terms.server";
import { insertPost } from "~/lib/repositories/posts.server";
import { insertPostTaggings } from "~/lib/repositories/taggings.server";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

const term = (slug: string) =>
  repo.insertTerm(db, { kind: "tag", slug, name: slug });

describe("terms repository", () => {
  it("counts posts per term and lists only published ones", async () => {
    const used = await term("used");
    const unused = await term("unused");
    for (const [slug, publishedAt] of [
      ["out", new Date("2029-01-01T00:00:00Z")],
      ["draft", null],
    ] as const) {
      const post = await insertPost(db, {
        slug,
        title: slug,
        body: "",
        publishedAt,
      });
      await insertPostTaggings(db, post.id, [used.id]);
    }

    expect(await repo.findTermWithPostCount(db, used.id)).toMatchObject({
      postCount: 2,
    });
    expect(
      (await repo.listTermsWithPostCounts(db)).map((t) => t.postCount),
    ).toEqual([0, 2]);
    expect(
      (await repo.listPublishedPostsOfTerm(db, "tag", "used")).map(
        (p) => p.slug,
      ),
    ).toEqual(["out"]);
    expect(
      await repo.listOtherTermsOfKind(db, { id: used.id, kind: "tag" }),
    ).toEqual([{ id: unused.id, name: "unused" }]);
    expect(await repo.listTermOptions(db)).toHaveLength(2);
  });

  it("updates and deletes one term", async () => {
    const a = await term("a");
    const b = await term("b");

    expect(await repo.updateTermById(db, a.id, { name: "z" })).toEqual([
      { id: a.id },
    ]);
    expect(await repo.updateTermById(db, -1, { name: "z" })).toEqual([]);
    expect((await repo.findTermById(db, a.id))?.name).toBe("z");

    await repo.deleteTermById(db, a.id);
    expect(await repo.findTermById(db, a.id)).toBeUndefined();
    expect(await repo.findTermById(db, b.id)).toBeDefined();
  });
});
