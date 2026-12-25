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
import * as repo from "~/lib/repositories/pages.server";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

const page = (slug: string, published: boolean) =>
  repo.insertPage(db, { slug, title: slug, body: "see /x", published });

describe("pages repository", () => {
  it("finds, lists, matches, updates and deletes pages", async () => {
    const b = await page("b", true);
    const a = await page("a", false);

    expect((await repo.findPageById(db, a.id))?.slug).toBe("a");
    expect(await repo.findPublishedPageBySlug(db, "a")).toBeUndefined();
    expect((await repo.findPublishedPageBySlug(db, "b"))?.id).toBe(b.id);
    expect((await repo.listPageSummaries(db)).map((p) => p.slug)).toEqual([
      "a",
      "b",
    ]);
    expect(await repo.listPageOptions(db)).toHaveLength(2);
    expect(await repo.listPagesWithBodyMatching(db, "/x", a.id)).toEqual([
      { id: b.id, title: "b" },
    ]);

    await repo.updatePageById(db, a.id, { title: "z" });
    expect((await repo.findPageById(db, a.id))?.title).toBe("z");
    await repo.deletePageById(db, a.id);
    expect(await repo.findPageById(db, a.id)).toBeUndefined();
    expect(await repo.findPageById(db, b.id)).toBeDefined();
  });
});
