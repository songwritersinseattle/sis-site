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
import * as repo from "~/lib/repositories/posts.server";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

const post = (slug: string, publishedAt: Date | null) =>
  repo.insertPost(db, {
    slug,
    title: slug,
    body: "see /x",
    publishedAt,
    legacyAuthorLogin: "ann",
  });

describe("posts repository", () => {
  it("keeps drafts out of the public reads", async () => {
    await post("old", new Date("2029-01-01T00:00:00Z"));
    await post("new", new Date("2030-01-01T00:00:00Z"));
    const draft = await post("draft", null);
    const slugs = (rows: { slug: string }[]) => rows.map((r) => r.slug);

    expect(await repo.countPublished(db)).toBe(2);
    expect(
      slugs(await repo.listPublished(db, { limit: 1, offset: 1 })),
    ).toEqual(["old"]);
    expect(slugs(await repo.listPublishedByAuthorLogin(db, "ann"))).toEqual([
      "new",
      "old",
    ]);
    expect(await repo.findPublishedPostBySlug(db, "draft")).toBeUndefined();
    expect(slugs(await repo.listPostSummaries(db))).toEqual([
      "draft",
      "new",
      "old",
    ]);
    expect(
      await repo.listPostsWithBodyMatching(db, "/x", draft.id),
    ).toHaveLength(2);
  });

  it("updates and deletes one post", async () => {
    const a = await post("a", null);
    const b = await post("b", null);

    await repo.updatePostById(db, a.id, { title: "z" });
    expect((await repo.findPostById(db, a.id))?.title).toBe("z");
    await repo.deletePostById(db, a.id);
    expect(await repo.findPostById(db, a.id)).toBeUndefined();
    expect(await repo.findPostById(db, b.id)).toBeDefined();
  });
});
