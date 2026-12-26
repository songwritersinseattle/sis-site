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
} from "~/routes/admin/terms/index";
import { action as newAction } from "~/routes/admin/terms/new";
import {
  action as showAction,
  loader as showLoader,
} from "~/routes/admin/terms/show";
import { userContext } from "~/lib/auth-context";
import { readDbContext } from "~/lib/db-context";
import { pages, posts, taggings, terms } from "~/lib/db/schema";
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
    request: new Request("http://localhost/admin/cms/terms", {
      method: fields ? "POST" : "GET",
      body: fields ? new URLSearchParams(fields) : undefined,
    }),
    params,
    context,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

async function insertTerm(
  kind: "tag" | "category",
  name: string,
  slug = name.toLowerCase(),
) {
  const [term] = await db
    .insert(terms)
    .values({ kind, name, slug })
    .returning({ id: terms.id });
  return term.id;
}

async function insertPost(slug = "hello", body = "Hi") {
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

const createFields = {
  _action: "createTerm",
  kind: "tag",
  name: "Open Mic",
  slug: "",
};
const updateFields = {
  _action: "updateTerm",
  kind: "tag",
  name: "Blues!",
  slug: "blues",
};

async function redirectOf(promise: Promise<unknown>) {
  const result = await promise;
  expect(result).toBeInstanceOf(Response);
  return (result as Response).headers.get("location");
}

describe("admin/terms index", () => {
  it("lists the terms with how many posts use each", async () => {
    const blues = await insertTerm("tag", "Blues");
    await insertTerm("category", "News");
    await tag(await insertPost(), blues);

    const { terms: rows } = await indexLoader(await makeArgs({}));

    expect(rows.map((t) => [t.name, t.postCount])).toEqual([
      ["News", 0],
      ["Blues", 1],
    ]);
  });

  it("deletes a term and takes it off its posts", async () => {
    const id = await insertTerm("tag", "Blues");
    const postId = await insertPost();
    await tag(postId, id);

    const result = await indexAction(
      await makeArgs({}, { _action: "deleteTerm", id: String(id) }),
    );

    expect(result).toEqual({ ok: true });
    expect(await db.select().from(terms)).toEqual([]);
    expect(await db.select().from(taggings)).toEqual([]);
    expect(await db.select().from(posts)).toHaveLength(1);
  });

  it("refuses a member, 404s a missing term, 400s a bad request", async () => {
    const id = await insertTerm("tag", "Blues");

    await expect(
      indexAction(
        await makeArgs({}, { _action: "deleteTerm", id: String(id) }, "member"),
      ),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      indexAction(await makeArgs({}, { _action: "deleteTerm", id: "99999" })),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      indexAction(await makeArgs({}, { _action: "deleteTerm", id: "x" })),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      indexAction(await makeArgs({}, { _action: "nope" })),
    ).rejects.toMatchObject({ status: 400 });
    expect(await db.select().from(terms)).toHaveLength(1);
  });
});

describe("admin/terms new", () => {
  it("creates a term, making the slug from the name, and goes to it", async () => {
    const location = await redirectOf(
      newAction(await makeArgs({}, createFields)),
    );

    const [term] = await db.select().from(terms);
    expect(term).toMatchObject({
      kind: "tag",
      name: "Open Mic",
      slug: "open-mic",
    });
    expect(location).toBe(`/admin/cms/terms/${term.id}`);
  });

  it("creates a category with the slug that was typed", async () => {
    await newAction(
      await makeArgs({}, { ...createFields, kind: "category", slug: "mics" }),
    );

    expect(await db.select().from(terms)).toMatchObject([
      { kind: "category", slug: "mics" },
    ]);
  });

  it("refuses a blank name, a bad slug and a bad kind, creating nothing", async () => {
    expect(
      await newAction(await makeArgs({}, { ...createFields, name: "  " })),
    ).toEqual({ error: "Name is required" });
    expect(
      await newAction(await makeArgs({}, { ...createFields, slug: "Not OK" })),
    ).toEqual({
      error: expect.stringMatching(/Slug can only have lowercase letters/),
    });
    await expect(
      newAction(await makeArgs({}, { ...createFields, kind: "other" })),
    ).rejects.toMatchObject({ status: 400 });
    expect(await db.select().from(terms)).toEqual([]);
  });

  it("refuses a slug the kind already has, but not another kind's", async () => {
    await insertTerm("tag", "Open Mic", "open-mic");

    await newAction(await makeArgs({}, { ...createFields, kind: "category" }));
    expect(await db.select().from(terms)).toHaveLength(2);
    // Last: a unique violation aborts the test's transaction.
    expect(await newAction(await makeArgs({}, createFields))).toEqual({
      error: "A tag at /tag/open-mic already exists.",
    });
  });

  it("refuses a member and a bad action", async () => {
    await expect(
      newAction(await makeArgs({}, createFields, "member")),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      newAction(await makeArgs({}, { ...createFields, _action: "x" })),
    ).rejects.toMatchObject({ status: 400 });
    expect(await db.select().from(terms)).toEqual([]);
  });
});

describe("admin/terms show", () => {
  it("loads the term, the others of its kind to merge into, and what links to it", async () => {
    const id = await insertTerm("tag", "Blues");
    await insertTerm("tag", "Folk");
    await insertTerm("category", "News");
    await tag(await insertPost(), id);
    await db.insert(pages).values({
      slug: "about",
      title: "About",
      body: "[blues](/tag/blues)",
    });

    const data = await showLoader(await makeArgs({ termId: String(id) }));

    expect(data.term).toMatchObject({ name: "Blues", postCount: 1 });
    expect(data.mergeTargets.map((t) => t.name)).toEqual(["Folk"]);
    expect(data.linkers.pages.map((p) => p.title)).toEqual(["About"]);
  });

  it("404s a missing or non-numeric term, and refuses a member", async () => {
    const id = await insertTerm("tag", "Blues");

    await expect(
      showLoader(await makeArgs({ termId: "99999" })),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      showLoader(await makeArgs({ termId: "abc" })),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      showLoader(await makeArgs({ termId: String(id) }, undefined, "member")),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      showAction(
        await makeArgs({ termId: String(id) }, updateFields, "member"),
      ),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("renames a term and moves its slug", async () => {
    const id = await insertTerm("tag", "Blues");

    const result = await showAction(
      await makeArgs(
        { termId: String(id) },
        { ...updateFields, slug: "the-blues" },
      ),
    );

    expect(result).toEqual({ ok: true });
    expect(await db.select().from(terms)).toMatchObject([
      { name: "Blues!", slug: "the-blues", kind: "tag" },
    ]);
  });

  it("never changes the kind, whatever is sent", async () => {
    const id = await insertTerm("tag", "Blues");

    await showAction(
      await makeArgs(
        { termId: String(id) },
        { ...updateFields, kind: "category" },
      ),
    );

    expect((await db.select().from(terms))[0].kind).toBe("tag");
  });

  it("refuses a blank slug, a blank name and a taken slug", async () => {
    const id = await insertTerm("tag", "Blues");
    await insertTerm("tag", "Folk");

    // The taken slug goes last: a unique violation aborts the test's
    // transaction.
    expect(
      await showAction(
        await makeArgs({ termId: String(id) }, { ...updateFields, slug: "" }),
      ),
    ).toEqual({ error: "Slug is required" });
    expect(
      await showAction(
        await makeArgs({ termId: String(id) }, { ...updateFields, name: "" }),
      ),
    ).toEqual({ error: "Name is required" });
    expect(
      await showAction(
        await makeArgs(
          { termId: String(id) },
          { ...updateFields, slug: "folk" },
        ),
      ),
    ).toEqual({ error: "A tag at /tag/folk already exists." });
  });

  it("merges a term into another and goes to the target", async () => {
    const source = await insertTerm("tag", "Blue");
    const target = await insertTerm("tag", "Blues");
    const postId = await insertPost();
    await tag(postId, source);

    const location = await redirectOf(
      showAction(
        await makeArgs(
          { termId: String(source) },
          { _action: "mergeTerm", targetId: String(target) },
        ),
      ),
    );

    expect(location).toBe(`/admin/cms/terms/${target}`);
    expect(await db.select().from(taggings)).toMatchObject([
      { termId: target, recordId: postId },
    ]);
    expect((await db.select().from(terms)).map((t) => t.name)).toEqual([
      "Blues",
    ]);
  });

  it("won't merge into itself, another kind or nothing", async () => {
    const source = await insertTerm("tag", "Blue");
    const category = await insertTerm("category", "News");

    for (const targetId of [String(source), String(category), "99999", ""]) {
      expect(
        await showAction(
          await makeArgs(
            { termId: String(source) },
            { _action: "mergeTerm", targetId },
          ),
        ),
      ).toEqual({ error: "Pick the one to merge this into" });
    }
    expect(await db.select().from(terms)).toHaveLength(2);
  });

  it("refuses a bad action", async () => {
    const id = await insertTerm("tag", "Blues");
    await expect(
      showAction(await makeArgs({ termId: String(id) }, { _action: "nope" })),
    ).rejects.toMatchObject({ status: 400 });
  });
});
