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
  insertTestUser,
  resetDb,
  rollbackDb,
  setupDb,
  stubDbTransactions,
  teardownDb,
} from "~/test/db";
import { isSlugTakenError } from "~/lib/contentAdmin.server";
import {
  contentRevisions,
  pages,
  posts,
  taggings,
  terms,
} from "~/lib/db/schema";
import {
  createPost,
  deletePost,
  findLinksToPost,
  getAuthorSummary,
  getPost,
  getPostTermIds,
  listPosts,
  listTerms,
  updatePost,
  type PostValues,
} from "~/lib/postAdmin.server";

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

const values: PostValues = {
  slug: "hello",
  title: "Hello",
  body: "First post.",
  publishedAt: new Date("2026-03-01T00:00:00Z"),
  authorUserId: null,
  authorName: "Char Seawell",
  termIds: [],
};

const revisionsOf = (id: number) =>
  db
    .select()
    .from(contentRevisions)
    .where(eq(contentRevisions.recordId, id))
    .orderBy(contentRevisions.id);

async function insertTerm(kind: "tag" | "category", name: string) {
  const [term] = await db
    .insert(terms)
    .values({ kind, name, slug: name.toLowerCase() })
    .returning({ id: terms.id });
  return term.id;
}

describe("createPost", () => {
  it("stores the post, its terms and a first revision signed by the editor", async () => {
    const editor = await insertTestUser();
    const author = await insertTestUser();
    const tag = await insertTerm("tag", "tips");
    const category = await insertTerm("category", "news");

    const { id } = await createPost(
      { ...values, authorUserId: author, termIds: [tag, category] },
      editor,
    );

    expect(await getPost(db, id)).toMatchObject({
      slug: "hello",
      title: "Hello",
      publishedAt: values.publishedAt,
      authorUserId: author,
      authorName: "Char Seawell",
    });
    expect(await getPostTermIds(db, id)).toEqual([tag, category]);
    expect(await revisionsOf(id)).toMatchObject([
      {
        recordType: "post",
        title: "Hello",
        body: "First post.",
        authorUserId: editor,
      },
    ]);
  });

  it("stores a draft as a post with no date", async () => {
    const editor = await insertTestUser();

    const { id } = await createPost({ ...values, publishedAt: null }, editor);

    expect((await getPost(db, id))?.publishedAt).toBeNull();
  });

  it("fails on a taken slug, which isSlugTakenError recognises as a post's", async () => {
    const editor = await insertTestUser();
    await createPost(values, editor);

    const error = await createPost(values, editor).catch((e) => e);

    expect(isSlugTakenError(error, "posts")).toBe(true);
    // The pages constraint has another name.
    expect(isSlugTakenError(error, "pages")).toBe(false);
    expect(isSlugTakenError(error)).toBe(false);
  });

  it("fails loudly on a term that doesn't exist, and keeps nothing", async () => {
    const editor = await insertTestUser();

    await expect(
      createPost({ ...values, termIds: [999999] }, editor),
    ).rejects.toThrow(/insert into "taggings"/);
    expect(await db.select().from(posts)).toHaveLength(0);
  });
});

describe("updatePost", () => {
  it("adds a revision only when the title or body changed", async () => {
    const editor = await insertTestUser();
    const { id } = await createPost(values, editor);

    await updatePost(id, { ...values, slug: "hello-2" }, editor);
    expect(await revisionsOf(id)).toHaveLength(1);

    await updatePost(id, { ...values, publishedAt: null }, editor);
    expect(await revisionsOf(id)).toHaveLength(1);

    await updatePost(id, { ...values, body: "Rewritten." }, editor);
    expect(await revisionsOf(id)).toHaveLength(2);
    expect((await revisionsOf(id))[1]).toMatchObject({ body: "Rewritten." });
  });

  it("replaces the post's terms, leaving other posts' alone", async () => {
    const editor = await insertTestUser();
    const a = await insertTerm("tag", "a");
    const b = await insertTerm("tag", "b");
    const c = await insertTerm("category", "c");
    const { id } = await createPost({ ...values, termIds: [a, b] }, editor);
    const { id: otherId } = await createPost(
      { ...values, slug: "other", termIds: [a] },
      editor,
    );

    await updatePost(id, { ...values, termIds: [b, c] }, editor);

    expect(await getPostTermIds(db, id)).toEqual([b, c]);
    expect(await getPostTermIds(db, otherId)).toEqual([a]);
  });

  it("keeps the WordPress login while the byline is unchanged", async () => {
    const editor = await insertTestUser();
    const { id } = await createPost(values, editor);
    await db.update(posts).set({ legacyAuthorLogin: "charseawell" });

    await updatePost(id, { ...values, title: "New title" }, editor);

    expect((await getPost(db, id))?.legacyAuthorLogin).toBe("charseawell");
  });

  it("drops the WordPress login when the byline changes, so it can't credit the old author", async () => {
    const editor = await insertTestUser();
    const { id } = await createPost(values, editor);
    await db.update(posts).set({ legacyAuthorLogin: "charseawell" });

    await updatePost(id, { ...values, authorName: "Someone Else" }, editor);

    expect(await getPost(db, id)).toMatchObject({
      authorName: "Someone Else",
      legacyAuthorLogin: null,
    });
  });

  it("leaves the cover image as it was", async () => {
    const editor = await insertTestUser();
    const { id } = await createPost(values, editor);
    await db.update(posts).set({ coverImage: "Wanz.jpg" });

    await updatePost(id, { ...values, title: "Again" }, editor);

    expect((await getPost(db, id))?.coverImage).toBe("Wanz.jpg");
  });

  it("throws for a post that isn't there", async () => {
    const editor = await insertTestUser();
    await expect(updatePost(999999, values, editor)).rejects.toThrow(
      "No post 999999 to update",
    );
  });
});

describe("deletePost", () => {
  it("deletes the post and its terms, keeps its revisions and other posts' terms", async () => {
    const editor = await insertTestUser();
    const tag = await insertTerm("tag", "a");
    const { id } = await createPost({ ...values, termIds: [tag] }, editor);
    const { id: otherId } = await createPost(
      { ...values, slug: "other", termIds: [tag] },
      editor,
    );

    await deletePost(id);

    expect(await getPost(db, id)).toBeUndefined();
    expect(await getPostTermIds(db, id)).toEqual([]);
    expect(await getPostTermIds(db, otherId)).toEqual([tag]);
    expect(await revisionsOf(id)).toHaveLength(1);
    expect(await db.select().from(taggings)).toHaveLength(1);
  });
});

describe("listPosts", () => {
  it("lists drafts first, then the newest", async () => {
    const editor = await insertTestUser();
    await createPost({ ...values, slug: "old", title: "Old" }, editor);
    await createPost(
      {
        ...values,
        slug: "new",
        title: "New",
        publishedAt: new Date("2026-06-01T00:00:00Z"),
      },
      editor,
    );
    await createPost(
      { ...values, slug: "draft", title: "Draft", publishedAt: null },
      editor,
    );

    expect((await listPosts(db)).map((p) => p.title)).toEqual([
      "Draft",
      "New",
      "Old",
    ]);
  });
});

describe("listTerms and getAuthorSummary", () => {
  it("lists categories before tags, by name", async () => {
    await insertTerm("tag", "b");
    await insertTerm("tag", "a");
    await insertTerm("category", "z");

    expect((await listTerms(db)).map((t) => `${t.kind}:${t.name}`)).toEqual([
      "category:z",
      "tag:a",
      "tag:b",
    ]);
  });

  it("finds a member by id, and nothing for an unknown one", async () => {
    const id = await insertTestUser();

    expect(await getAuthorSummary(db, id)).toMatchObject({
      id,
      name: expect.stringContaining("Test User"),
      email: `${id}@example.com`,
    });
    expect(await getAuthorSummary(db, "nobody")).toBeUndefined();
  });
});

describe("findLinksToPost", () => {
  it("finds pages and posts linking by /posts/slug or the WordPress permalink", async () => {
    const editor = await insertTestUser();
    await createPost({ ...values, slug: "target", title: "Target" }, editor);
    await createPost(
      {
        ...values,
        slug: "a",
        title: "A",
        body: "See [it](/posts/target).",
      },
      editor,
    );
    await createPost(
      {
        ...values,
        slug: "b",
        title: "B",
        body: 'Old <a href="/2011/08/target/">link</a>.',
      },
      editor,
    );
    await db.insert(pages).values({
      slug: "p",
      title: "P",
      body: "[go](https://www.songwritersinseattle.com/posts/target#top)",
    });

    const found = await findLinksToPost(db, "target");

    expect(found.posts.map((p) => p.title)).toEqual(["A", "B"]);
    expect(found.pages.map((p) => p.title)).toEqual(["P"]);
  });

  it("ignores other posts with the same start, other paths, and the post itself", async () => {
    const editor = await insertTestUser();
    const { id } = await createPost(
      {
        ...values,
        slug: "target",
        title: "Target",
        body: "[me](/posts/target)",
      },
      editor,
    );
    await createPost(
      {
        ...values,
        slug: "x",
        title: "X",
        body: "[no](/posts/target-two) [no](/target) [no](/other/posts/target)",
      },
      editor,
    );

    const found = await findLinksToPost(db, "target", id);

    expect(found).toEqual({ pages: [], posts: [] });
  });
});
