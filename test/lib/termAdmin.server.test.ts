import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import { eq } from "drizzle-orm";
import {
  db,
  resetDb,
  rollbackDb,
  setupDb,
  stubDbTransactions,
  teardownDb,
} from "~/test/db";
import { pages, posts, taggings, terms } from "~/lib/db/schema";
import {
  createTerm,
  deleteTerm,
  findLinksToTerm,
  getTerm,
  isTermSlugTakenError,
  listMergeTargets,
  listTermsWithCounts,
  mergeTerms,
  updateTerm,
} from "~/lib/termAdmin.server";

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

async function insertPost(slug: string, body = "Body") {
  const [row] = await db
    .insert(posts)
    .values({ slug, title: slug, body, publishedAt: new Date() })
    .returning({ id: posts.id });
  return row.id;
}

async function tag(postId: number, termId: number) {
  await db
    .insert(taggings)
    .values({ recordType: "post", recordId: postId, termId });
}

async function termIdsOf(postId: number) {
  const rows = await db
    .select({ termId: taggings.termId })
    .from(taggings)
    .where(eq(taggings.recordId, postId));
  return rows.map((r) => r.termId).sort();
}

describe("listTermsWithCounts", () => {
  it("counts the posts each term is on, by kind then name", async () => {
    const { id: blues } = await createTerm("tag", {
      slug: "blues",
      name: "Blues",
    });
    const { id: folk } = await createTerm("tag", {
      slug: "folk",
      name: "Folk",
    });
    const { id: news } = await createTerm("category", {
      slug: "news",
      name: "News",
    });
    const a = await insertPost("a");
    const b = await insertPost("b");
    await tag(a, blues);
    await tag(b, blues);
    await tag(b, news);

    const list = await listTermsWithCounts(db);

    expect(list.map((t) => [t.kind, t.name, t.postCount])).toEqual([
      ["category", "News", 1],
      ["tag", "Blues", 2],
      ["tag", "Folk", 0],
    ]);
    expect(list.find((t) => t.id === folk)?.postCount).toBe(0);
  });

  it("finds one term with its count", async () => {
    const { id } = await createTerm("tag", { slug: "blues", name: "Blues" });
    await tag(await insertPost("a"), id);

    expect(await getTerm(db, id)).toMatchObject({
      name: "Blues",
      kind: "tag",
      postCount: 1,
    });
    expect(await getTerm(db, id + 1000)).toBeUndefined();
  });
});

describe("updateTerm", () => {
  it("renames a term and moves its slug", async () => {
    const { id } = await createTerm("tag", { slug: "blues", name: "Blues" });

    await updateTerm(id, { slug: "the-blues", name: "The Blues" });

    expect(await getTerm(db, id)).toMatchObject({
      slug: "the-blues",
      name: "The Blues",
      kind: "tag",
    });
  });

  it("throws for a term that isn't there", async () => {
    await expect(updateTerm(999999, { slug: "x", name: "X" })).rejects.toThrow(
      /No term 999999 to update/,
    );
  });

  it("refuses a slug another term of the kind has, and knows the error", async () => {
    await createTerm("tag", { slug: "blues", name: "Blues" });
    const { id } = await createTerm("tag", { slug: "folk", name: "Folk" });

    const error = await updateTerm(id, { slug: "blues", name: "Folk" }).catch(
      (e: unknown) => e,
    );

    expect(isTermSlugTakenError(error)).toBe(true);
    expect(isTermSlugTakenError(new Error("something else"))).toBe(false);
  });

  it("lets a tag and a category share a slug", async () => {
    await createTerm("tag", { slug: "news", name: "News" });

    await expect(
      createTerm("category", { slug: "news", name: "News" }),
    ).resolves.toMatchObject({ id: expect.any(Number) });
  });
});

describe("mergeTerms", () => {
  it("moves the posts to the target and deletes the source", async () => {
    const { id: source } = await createTerm("tag", {
      slug: "blue",
      name: "Blue",
    });
    const { id: target } = await createTerm("tag", {
      slug: "blues",
      name: "Blues",
    });
    const a = await insertPost("a");
    await tag(a, source);

    await mergeTerms(source, target);

    expect(await termIdsOf(a)).toEqual([target]);
    expect(await getTerm(db, source)).toBeUndefined();
    expect((await getTerm(db, target))?.postCount).toBe(1);
  });

  it("keeps a post that had both on the target once, and leaves others alone", async () => {
    const { id: source } = await createTerm("tag", {
      slug: "blue",
      name: "Blue",
    });
    const { id: target } = await createTerm("tag", {
      slug: "blues",
      name: "Blues",
    });
    const { id: other } = await createTerm("tag", {
      slug: "folk",
      name: "Folk",
    });
    const both = await insertPost("both");
    const onlySource = await insertPost("only-source");
    await tag(both, source);
    await tag(both, target);
    await tag(both, other);
    await tag(onlySource, source);

    await mergeTerms(source, target);

    expect(await termIdsOf(both)).toEqual([target, other].sort());
    expect(await termIdsOf(onlySource)).toEqual([target]);
    expect((await getTerm(db, target))?.postCount).toBe(2);
  });

  it("refuses to merge a tag into a category", async () => {
    const { id: tagId } = await createTerm("tag", {
      slug: "news",
      name: "News",
    });
    const { id: category } = await createTerm("category", {
      slug: "news",
      name: "News",
    });
    const a = await insertPost("a");
    await tag(a, tagId);

    await expect(mergeTerms(tagId, category)).rejects.toThrow(
      /Only a tag into a tag/,
    );
    expect(await termIdsOf(a)).toEqual([tagId]);
  });

  it("refuses to merge a term into itself", async () => {
    const { id } = await createTerm("tag", { slug: "blues", name: "Blues" });

    await expect(mergeTerms(id, id)).rejects.toThrow(/into itself/);
    expect(await getTerm(db, id)).toBeDefined();
  });

  it("offers the other terms of the same kind as targets", async () => {
    const { id } = await createTerm("tag", { slug: "blue", name: "Blue" });
    await createTerm("tag", { slug: "blues", name: "Blues" });
    await createTerm("category", { slug: "news", name: "News" });

    expect(
      (await listMergeTargets(db, { id, kind: "tag" })).map((t) => t.name),
    ).toEqual(["Blues"]);
  });
});

describe("deleteTerm", () => {
  it("deletes the term and takes it off its posts, keeping the posts", async () => {
    const { id } = await createTerm("tag", { slug: "blues", name: "Blues" });
    const a = await insertPost("a");
    await tag(a, id);

    await deleteTerm(id);

    expect(await db.select().from(terms)).toEqual([]);
    expect(await termIdsOf(a)).toEqual([]);
    expect(await db.select().from(posts)).toHaveLength(1);
  });
});

describe("findLinksToTerm", () => {
  it("finds the pages and posts that link to the term's archive", async () => {
    await db.insert(pages).values({
      slug: "about",
      title: "About",
      body: "See [blues](/tag/blues).",
    });
    await insertPost("p", 'Try <a href="/tag/blues">this</a>');
    await insertPost(
      "q",
      "No link, but /tag/blues-rock and [x](/category/blues).",
    );

    const linkers = await findLinksToTerm(db, "tag", "blues");

    expect(linkers.pages.map((p) => p.title)).toEqual(["About"]);
    expect(linkers.posts.map((p) => p.title)).toEqual(["p"]);
  });
});
