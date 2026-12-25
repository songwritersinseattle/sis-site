import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import { db, resetDb, rollbackDb, setupDb, teardownDb } from "~/test/db";
import { posts, taggings, terms } from "~/lib/db/schema";
import { POST_IMAGE_BASE_URL } from "~/lib/imagePaths";
import {
  countPublishedPosts,
  getPublishedPost,
  getPublishedPostDate,
  listPostsByAuthorLogin,
  listPostsByTerm,
  listPublishedPosts,
} from "~/lib/posts.server";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

const day = (date: string) => new Date(`${date}T00:00:00Z`);

async function addPost(
  slug: string,
  values: Partial<typeof posts.$inferInsert> = {},
) {
  const [post] = await db
    .insert(posts)
    .values({
      slug,
      title: slug.toUpperCase(),
      body: `Body of ${slug}.`,
      publishedAt: day("2013-01-01"),
      ...values,
    })
    .returning();
  return post;
}

async function tag(
  postId: number,
  kind: "tag" | "category",
  slug: string,
  name = slug,
) {
  const [term] = await db
    .insert(terms)
    .values({ kind, slug, name })
    .onConflictDoNothing()
    .returning();
  const termId =
    term?.id ??
    (await db.query.terms.findFirst({
      where: (t, { and, eq }) => and(eq(t.kind, kind), eq(t.slug, slug)),
    }))!.id;
  await db
    .insert(taggings)
    .values({ recordType: "post", recordId: postId, termId });
}

describe("listPublishedPosts", () => {
  it("lists published posts newest first, a page at a time, leaving drafts out", async () => {
    await addPost("old", { publishedAt: day("2012-05-01") });
    await addPost("new", { publishedAt: day("2014-05-01") });
    await addPost("middle", { publishedAt: day("2013-05-01") });
    await addPost("draft", { publishedAt: null });

    const all = await listPublishedPosts(db, { limit: 10, offset: 0 });
    const second = await listPublishedPosts(db, { limit: 1, offset: 1 });

    expect(all.map((p) => p.slug)).toEqual(["new", "middle", "old"]);
    expect(second.map((p) => p.slug)).toEqual(["middle"]);
    expect(await countPublishedPosts(db)).toBe(3);
  });

  it("orders posts on the same day by slug", async () => {
    await addPost("b");
    await addPost("a");

    const list = await listPublishedPosts(db, { limit: 10, offset: 0 });

    expect(list.map((p) => p.slug)).toEqual(["a", "b"]);
  });

  it("gives each post a plain-text excerpt and its byline", async () => {
    await addPost("hello", {
      body: "Some **bold** words.\n\n![pic](images/a.jpg)",
      authorName: "Char Seawell",
      legacyAuthorLogin: "charseawell",
    });

    const [post] = await listPublishedPosts(db, { limit: 1, offset: 0 });

    expect(post).toMatchObject({
      title: "HELLO",
      publishedAt: day("2013-01-01"),
      authorName: "Char Seawell",
      authorLogin: "charseawell",
      excerpt: "Some bold words.",
    });
  });
});

describe("getPublishedPost", () => {
  it("renders the body, with its images served from the post-content folder", async () => {
    await addPost("pics", { body: "![pic](images/a.jpg) and **more**" });

    const post = await getPublishedPost(db, "pics");

    expect(POST_IMAGE_BASE_URL).toBe("/post-content/");
    expect(post?.html).toContain('src="/post-content/images/a.jpg"');
    expect(post?.html).toContain("<strong>more</strong>");
    expect(post?.description).toBe("and more");
  });

  it("does not return a draft or a post that isn't there", async () => {
    await addPost("draft", { publishedAt: null });

    expect(await getPublishedPost(db, "draft")).toBeUndefined();
    expect(await getPublishedPost(db, "nope")).toBeUndefined();
  });
});

describe("getPublishedPostDate", () => {
  it("is the date of a published post only", async () => {
    await addPost("dated", { publishedAt: day("2012-01-15") });
    await addPost("draft", { publishedAt: null });

    expect(await getPublishedPostDate(db, "dated")).toEqual(day("2012-01-15"));
    expect(await getPublishedPostDate(db, "draft")).toBeUndefined();
  });
});

describe("listPostsByTerm", () => {
  it("lists a term's published posts, newest first, with the term's name", async () => {
    const old = await addPost("old", { publishedAt: day("2012-01-01") });
    const recent = await addPost("recent", { publishedAt: day("2014-01-01") });
    const draft = await addPost("draft", { publishedAt: null });
    const other = await addPost("other");
    for (const post of [old, recent, draft]) {
      await tag(post.id, "tag", "nwme", "NWME");
    }
    await tag(other.id, "tag", "else");

    const result = await listPostsByTerm(db, "tag", "nwme");

    expect(result?.name).toBe("NWME");
    expect(result?.posts.map((p) => p.slug)).toEqual(["recent", "old"]);
  });

  it("keeps tags and categories apart", async () => {
    const post = await addPost("one");
    await tag(post.id, "tag", "blog");

    expect(await listPostsByTerm(db, "category", "blog")).toBeUndefined();
    expect(await listPostsByTerm(db, "tag", "blog")).toBeDefined();
  });

  it("is undefined when no published post has it", async () => {
    const draft = await addPost("draft", { publishedAt: null });
    await tag(draft.id, "tag", "hidden");

    expect(await listPostsByTerm(db, "tag", "hidden")).toBeUndefined();
    expect(await listPostsByTerm(db, "tag", "nothing")).toBeUndefined();
  });
});

describe("listPostsByAuthorLogin", () => {
  it("lists the published posts imported under a login", async () => {
    await addPost("mine", { legacyAuthorLogin: "griffin" });
    await addPost("hidden", {
      legacyAuthorLogin: "griffin",
      publishedAt: null,
    });
    await addPost("theirs", { legacyAuthorLogin: "jeffhatch" });

    const list = await listPostsByAuthorLogin(db, "griffin");

    expect(list.map((p) => p.slug)).toEqual(["mine"]);
    expect(await listPostsByAuthorLogin(db, "nobody")).toEqual([]);
  });
});
