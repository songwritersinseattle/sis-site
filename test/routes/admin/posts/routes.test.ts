import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import {
  action as indexAction,
  loader as indexLoader,
} from "~/routes/admin/posts/index";
import {
  action as newAction,
  loader as newLoader,
} from "~/routes/admin/posts/new";
import {
  action as showAction,
  loader as showLoader,
} from "~/routes/admin/posts/show";
import { userContext } from "~/lib/auth-context";
import { readDbContext } from "~/lib/db-context";
import { contentRevisions, posts, taggings, terms } from "~/lib/db/schema";
import { todayAsPostDate } from "~/lib/postDate";
import {
  db,
  insertTestUser,
  resetDb,
  rollbackDb,
  setupDb,
  stubDbTransactions,
  teardownDb,
} from "~/test/db";

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

type Who = "superadmin" | "member";

/**
 * Loader and action args for a signed-in user. Only the roles differ between
 * the two: `getAbility` builds the ability from them, as it does per request.
 */
async function makeArgs(
  params: Record<string, string>,
  fields?: Record<string, string>,
  who: Who = "superadmin",
) {
  const id = await insertTestUser();
  const context = new Map();
  context.set(readDbContext, db);
  context.set(userContext, {
    id,
    name: "Tester",
    email: "tester@example.com",
    roles: who === "superadmin" ? ["superadmin"] : [],
  });
  return {
    request: new Request("http://localhost/admin/cms/posts", {
      method: fields ? "POST" : "GET",
      body: fields ? new URLSearchParams(fields) : undefined,
    }),
    params,
    context,
    userId: id,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

const createFields = {
  _action: "createPost",
  title: "Hello",
  slug: "hello",
  body: "First **post**.",
  published: "true",
  publishedOn: "2026-03-01",
  authorUserId: "",
  authorName: "Char Seawell",
  termIds: "",
};

async function insertPost(values: Partial<typeof posts.$inferInsert> = {}) {
  const [row] = await db
    .insert(posts)
    .values({
      slug: "hello",
      title: "Hello",
      body: "First post.",
      publishedAt: new Date("2026-03-01T00:00:00Z"),
      authorName: "Char Seawell",
      ...values,
    })
    .returning({ id: posts.id });
  return row.id;
}

async function insertTerm(kind: "tag" | "category", name: string) {
  const [term] = await db
    .insert(terms)
    .values({ kind, name, slug: name.toLowerCase() })
    .returning({ id: terms.id });
  return term.id;
}

type FormErrorResult = { formState: { errors: string[] } };

describe("admin/posts index", () => {
  it("lists the posts, drafts first", async () => {
    await insertPost({ slug: "old", title: "Old" });
    await insertPost({ slug: "draft", title: "Draft", publishedAt: null });

    const { posts: rows } = await indexLoader(await makeArgs({}));

    expect(rows.map((p) => p.title)).toEqual(["Draft", "Old"]);
  });

  it("deletes a post and its tags, keeping its revisions", async () => {
    const tag = await insertTerm("tag", "a");
    const id = await insertPost();
    await db
      .insert(taggings)
      .values({ recordType: "post", recordId: id, termId: tag });
    await db.insert(contentRevisions).values({
      recordType: "post",
      recordId: id,
      title: "Hello",
      body: "First post.",
    });

    const result = await indexAction(
      await makeArgs({}, { _action: "deletePost", id: String(id) }),
    );

    expect(result).toEqual({ ok: true });
    expect(await db.select().from(posts)).toEqual([]);
    expect(await db.select().from(taggings)).toEqual([]);
    expect(await db.select().from(contentRevisions)).toHaveLength(1);
  });

  it("refuses a member, who must not delete anything", async () => {
    const id = await insertPost();

    await expect(
      indexAction(
        await makeArgs({}, { _action: "deletePost", id: String(id) }, "member"),
      ),
    ).rejects.toMatchObject({ status: 403 });
    expect(await db.select().from(posts)).toHaveLength(1);
  });

  it("404s for a missing post and 400s for a bad id or action", async () => {
    await expect(
      indexAction(await makeArgs({}, { _action: "deletePost", id: "9999" })),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      indexAction(await makeArgs({}, { _action: "deletePost", id: "x" })),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      indexAction(await makeArgs({}, { _action: "nope" })),
    ).rejects.toMatchObject({ status: 400 });
  });
});

describe("admin/posts new", () => {
  it("offers the terms, and the editor as the default author", async () => {
    await insertTerm("tag", "tips");
    const args = await makeArgs({});

    const data = await newLoader(args);

    expect(data.terms.map((t) => t.name)).toEqual(["tips"]);
    expect(data.author).toMatchObject({ id: args.userId, name: "Tester" });
  });

  it("creates a post with its first revision and goes to its edit page", async () => {
    const args = await makeArgs({}, createFields);

    const response = (await newAction(args)) as Response;

    const [row] = await db.select().from(posts);
    expect(response.headers.get("Location")).toBe(`/admin/cms/posts/${row.id}`);
    expect(row).toMatchObject({
      slug: "hello",
      title: "Hello",
      body: "First **post**.",
      publishedAt: new Date("2026-03-01T00:00:00Z"),
      authorUserId: null,
      authorName: "Char Seawell",
    });
    expect(await db.select().from(contentRevisions)).toMatchObject([
      { recordType: "post", recordId: row.id, authorUserId: args.userId },
    ]);
  });

  it("makes the slug from the title when it is left blank", async () => {
    await newAction(
      await makeArgs(
        {},
        { ...createFields, slug: "", title: "Open Mic Night!" },
      ),
    );
    expect((await db.select().from(posts))[0].slug).toBe("open-mic-night");
  });

  it("keeps an unpublished post a draft, whatever its date field says", async () => {
    await newAction(
      await makeArgs({}, { ...createFields, published: "false" }),
    );
    expect((await db.select().from(posts))[0].publishedAt).toBeNull();
  });

  it("dates a published post with no date as today in Seattle", async () => {
    await newAction(await makeArgs({}, { ...createFields, publishedOn: "" }));
    expect((await db.select().from(posts))[0].publishedAt).toEqual(
      todayAsPostDate(),
    );
  });

  it("credits the picked author, and uses their name when no byline is typed", async () => {
    const author = await insertTestUser();
    await newAction(
      await makeArgs(
        {},
        { ...createFields, authorUserId: author, authorName: "" },
      ),
    );

    expect((await db.select().from(posts))[0]).toMatchObject({
      authorUserId: author,
      authorName: expect.stringContaining("Test User"),
    });
  });

  it("lets a typed byline win over the author's name", async () => {
    const author = await insertTestUser();
    await newAction(
      await makeArgs(
        {},
        { ...createFields, authorUserId: author, authorName: "The Board" },
      ),
    );

    expect((await db.select().from(posts))[0]).toMatchObject({
      authorUserId: author,
      authorName: "The Board",
    });
  });

  it("saves the chosen tags and categories", async () => {
    const tag = await insertTerm("tag", "tips");
    const category = await insertTerm("category", "news");

    await newAction(
      await makeArgs({}, { ...createFields, termIds: `${tag},${category}` }),
    );

    expect(
      (await db.select().from(taggings)).map((t) => t.termId).sort(),
    ).toEqual([tag, category].sort());
  });

  it.each([
    ["a blank title", { title: "  " }, "Title is required"],
    [
      "a slug with spaces",
      { slug: "two words" },
      "Slug can only have lowercase letters, numbers, hyphens and underscores, like our-first-post",
    ],
    [
      "a publish date that isn't one",
      { publishedOn: "2026-02-31" },
      "Publish date must be a date, like 2026-03-01",
    ],
    [
      "a tag that isn't an id",
      { termIds: "abc" },
      "A tag or category isn't valid. Reload and try again.",
    ],
    [
      "an author who has no account",
      { authorUserId: "nobody" },
      "That author doesn't have an account any more.",
    ],
  ])("refuses %s, and creates nothing", async (_name, override, message) => {
    const result = (await newAction(
      await makeArgs({}, { ...createFields, ...override }),
    )) as FormErrorResult;

    expect(result.formState.errors).toEqual([message]);
    expect(await db.select().from(posts)).toEqual([]);
  });

  it("refuses a slug another post has, without a second post or revision", async () => {
    await insertPost({ slug: "hello" });

    const result = (await newAction(
      await makeArgs({}, createFields),
    )) as FormErrorResult;

    expect(result.formState.errors).toEqual([
      "A post at /posts/hello already exists.",
    ]);
    expect(await db.select().from(posts)).toHaveLength(1);
    expect(await db.select().from(contentRevisions)).toEqual([]);
  });

  it("refuses a member", async () => {
    await expect(
      newAction(await makeArgs({}, createFields, "member")),
    ).rejects.toMatchObject({ status: 403 });
    expect(await db.select().from(posts)).toEqual([]);
  });

  it("400s for an unknown action", async () => {
    await expect(
      newAction(await makeArgs({}, { ...createFields, _action: "nope" })),
    ).rejects.toMatchObject({ status: 400 });
  });
});

describe("admin/posts show", () => {
  const updateFields = { ...createFields, _action: "updatePost" };

  it("404s for a missing or non-numeric post", async () => {
    await expect(
      showLoader(await makeArgs({ postId: "999999" })),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      showLoader(await makeArgs({ postId: "abc" })),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("loads the post, its terms and author, who links to it, and a preview", async () => {
    const author = await insertTestUser();
    const tag = await insertTerm("tag", "tips");
    const id = await insertPost({
      body: "## Hi\n\nWe **sing**.",
      authorUserId: author,
    });
    await db
      .insert(taggings)
      .values({ recordType: "post", recordId: id, termId: tag });
    await insertPost({
      slug: "other",
      title: "Other",
      body: "See [it](/posts/hello).",
    });

    const data = await showLoader(await makeArgs({ postId: String(id) }));

    expect(data.initialValues).toMatchObject({
      slug: "hello",
      title: "Hello",
      published: true,
      publishedOn: "2026-03-01",
      authorUserId: author,
      authorName: "Char Seawell",
      termIds: String(tag),
    });
    expect(data.initialAuthor).toMatchObject({ id: author });
    expect(data.terms.map((t) => t.name)).toEqual(["tips"]);
    expect(data.linkers.posts.map((p) => p.title)).toEqual(["Other"]);
    expect(data.preview.html).toContain("<strong>sing</strong>");
    expect(data.editorMode).toBe("wysiwyg");
  });

  it("previews a draft, which the public post won't show, and has no date", async () => {
    const id = await insertPost({ publishedAt: null, body: "Secret." });

    const data = await showLoader(await makeArgs({ postId: String(id) }));

    expect(data.preview.html).toContain("Secret.");
    expect(data.preview.publishedAt).toBeNull();
    expect(data.initialValues).toMatchObject({
      published: false,
      publishedOn: "",
    });
  });

  it("opens a body rich text would damage in source", async () => {
    // Strikethrough renders on the site, but the editor doesn't know it.
    const id = await insertPost({ body: "Some ~~struck~~ words." });

    const data = await showLoader(await makeArgs({ postId: String(id) }));

    expect(data.editorMode).toBe("source");
  });

  it("refuses a member, for the loader and the action", async () => {
    const id = await insertPost();

    await expect(
      showLoader(await makeArgs({ postId: String(id) }, undefined, "member")),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      showAction(
        await makeArgs({ postId: String(id) }, updateFields, "member"),
      ),
    ).rejects.toMatchObject({ status: 403 });
  });

  describe("update", () => {
    it("saves the changes, and adds a revision when the body changed", async () => {
      const id = await insertPost();
      const args = await makeArgs(
        { postId: String(id) },
        { ...updateFields, body: "Rewritten." },
      );

      expect(await showAction(args)).toEqual({ ok: true });

      expect((await db.select().from(posts))[0].body).toBe("Rewritten.");
      expect(await db.select().from(contentRevisions)).toMatchObject([
        { recordId: id, body: "Rewritten.", authorUserId: args.userId },
      ]);
    });

    it("moves a post to a new slug, without a revision", async () => {
      const id = await insertPost({ body: "First **post**." });

      await showAction(
        await makeArgs({ postId: String(id) }, { ...updateFields, slug: "hi" }),
      );

      expect((await db.select().from(posts))[0].slug).toBe("hi");
      expect(await db.select().from(contentRevisions)).toEqual([]);
    });

    it("turns a published post back into a draft", async () => {
      const id = await insertPost();

      await showAction(
        await makeArgs(
          { postId: String(id) },
          { ...updateFields, published: "false" },
        ),
      );

      expect((await db.select().from(posts))[0].publishedAt).toBeNull();
    });

    it("drops the WordPress login when the byline changes", async () => {
      const id = await insertPost({ legacyAuthorLogin: "charseawell" });

      await showAction(
        await makeArgs(
          { postId: String(id) },
          { ...updateFields, authorName: "Someone Else" },
        ),
      );

      expect((await db.select().from(posts))[0]).toMatchObject({
        authorName: "Someone Else",
        legacyAuthorLogin: null,
      });
    });

    it("requires a slug, since a blank one would silently move the post", async () => {
      const id = await insertPost();

      const result = (await showAction(
        await makeArgs({ postId: String(id) }, { ...updateFields, slug: "" }),
      )) as FormErrorResult;

      expect(result.formState.errors).toEqual(["Slug is required"]);
    });

    it("refuses a slug another post has", async () => {
      await insertPost({ slug: "taken", title: "Taken" });
      const id = await insertPost();

      const result = (await showAction(
        await makeArgs(
          { postId: String(id) },
          { ...updateFields, slug: "taken" },
        ),
      )) as FormErrorResult;

      expect(result.formState.errors).toEqual([
        "A post at /posts/taken already exists.",
      ]);
    });

    it("400s for an unknown action", async () => {
      const id = await insertPost();
      await expect(
        showAction(
          await makeArgs(
            { postId: String(id) },
            { ...updateFields, _action: "nope" },
          ),
        ),
      ).rejects.toMatchObject({ status: 400 });
    });
  });
});
