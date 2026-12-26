import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import { loader as pageHistory } from "~/routes/admin/pages/history";
import {
  action as pageRevisionAction,
  loader as pageRevision,
} from "~/routes/admin/pages/revision";
import { loader as postHistory } from "~/routes/admin/posts/history";
import {
  action as postRevisionAction,
  loader as postRevision,
} from "~/routes/admin/posts/revision";
import { userContext } from "~/lib/auth-context";
import { readDbContext } from "~/lib/db-context";
import { contentRevisions, pages, posts } from "~/lib/db/schema";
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
  {
    fields,
    query = "",
    who = "superadmin",
  }: {
    fields?: Record<string, string>;
    query?: string;
    who?: Who;
  } = {},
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
    request: new Request(`http://localhost/admin/x${query}`, {
      method: fields ? "POST" : "GET",
      body: fields ? new URLSearchParams(fields) : undefined,
    }),
    params,
    context,
    editorId: id,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

const kinds = [
  {
    kind: "page" as const,
    idParam: "pageId",
    adminPath: "/admin/cms/pages",
    history: pageHistory,
    revision: pageRevision,
    restore: pageRevisionAction,
    insert: async (title: string, body: string) => {
      const [row] = await db
        .insert(pages)
        .values({ slug: "about", title, body })
        .returning({ id: pages.id });
      return row.id;
    },
    current: async () => (await db.select().from(pages))[0],
  },
  {
    kind: "post" as const,
    idParam: "postId",
    adminPath: "/admin/cms/posts",
    history: postHistory,
    revision: postRevision,
    restore: postRevisionAction,
    insert: async (title: string, body: string) => {
      const [row] = await db
        .insert(posts)
        .values({ slug: "hello", title, body, publishedAt: new Date() })
        .returning({ id: posts.id });
      return row.id;
    },
    current: async () => (await db.select().from(posts))[0],
  },
];

async function addRev(
  kind: "page" | "post",
  recordId: number,
  title: string,
  body: string,
  createdAt: string,
) {
  const [row] = await db
    .insert(contentRevisions)
    .values({
      recordType: kind,
      recordId,
      title,
      body,
      createdAt: new Date(createdAt),
    })
    .returning({ id: contentRevisions.id });
  return row.id;
}

describe.each(kinds)("$kind history", (k) => {
  it("lists the revisions newest first and says which is current", async () => {
    const id = await k.insert("Two", "b\n");
    await addRev(k.kind, id, "One", "a\n", "2026-01-01T00:00:00Z");
    await addRev(k.kind, id, "Two", "b\n", "2026-02-01T00:00:00Z");

    const data = await k.history(await makeArgs({ [k.idParam]: String(id) }));

    expect(data.adminPath).toBe(k.adminPath);
    expect(data.record).toEqual({ id, title: "Two" });
    expect(data.revisions.map((r) => [r.title, r.isCurrent])).toEqual([
      ["Two", true],
      ["One", false],
    ]);
    // The list never carries the bodies.
    expect(data.revisions[0]).not.toHaveProperty("body");
  });

  it("404s a missing record and refuses a member", async () => {
    const id = await k.insert("Two", "b");

    await expect(
      k.history(await makeArgs({ [k.idParam]: "99999" })),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      k.history(await makeArgs({ [k.idParam]: "abc" })),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      k.history(await makeArgs({ [k.idParam]: String(id) }, { who: "member" })),
    ).rejects.toMatchObject({ status: 403 });
  });
});

describe.each(kinds)("$kind revision", (k) => {
  async function setup() {
    const id = await k.insert("Third", "a\nb\nc\nd\n");
    const first = await addRev(
      k.kind,
      id,
      "First",
      "a\nb\n",
      "2026-01-01T00:00:00Z",
    );
    const second = await addRev(
      k.kind,
      id,
      "Second",
      "a\nB\n",
      "2026-02-01T00:00:00Z",
    );
    const third = await addRev(
      k.kind,
      id,
      "Third",
      "a\nb\nc\nd\n",
      "2026-03-01T00:00:00Z",
    );
    return { id, first, second, third };
  }
  const args = (id: number, revisionId: number, extra = {}) =>
    makeArgs(
      { [k.idParam]: String(id), revisionId: String(revisionId) },
      extra,
    );

  it("compares a revision with the one before it by default", async () => {
    const { id, second } = await setup();

    const data = await k.revision(await args(id, second));

    expect(data).toMatchObject({
      compare: "previous",
      isFirst: false,
      isCurrent: false,
      bodyChanged: true,
      titleChange: { before: "First", after: "Second" },
    });
    expect(data.rows).toEqual([
      { kind: "same", text: "a" },
      { kind: "removed", text: "b" },
      { kind: "added", text: "B" },
    ]);
  });

  it("shows the first revision as all added", async () => {
    const { id, first } = await setup();

    const data = await k.revision(await args(id, first));

    expect(data.isFirst).toBe(true);
    expect(data.titleChange).toEqual({ before: "", after: "First" });
    expect(data.rows.map((r) => r.kind)).toEqual(["added", "added"]);
  });

  it("compares with the record as it is now, for what restoring would change", async () => {
    const { id, second } = await setup();

    const data = await k.revision(
      await args(id, second, { query: "?compare=current" }),
    );

    expect(data.compare).toBe("current");
    expect(data.titleChange).toEqual({ before: "Third", after: "Second" });
    expect(data.rows).toEqual([
      { kind: "same", text: "a" },
      { kind: "removed", text: "b" },
      { kind: "removed", text: "c" },
      { kind: "removed", text: "d" },
      { kind: "added", text: "B" },
    ]);
  });

  it("knows the current revision, and an unchanged body", async () => {
    const { id, third } = await setup();

    const data = await k.revision(
      await args(id, third, { query: "?compare=current" }),
    );

    expect(data).toMatchObject({
      isCurrent: true,
      bodyChanged: false,
      titleChange: null,
    });
  });

  it("404s a revision that isn't there, and refuses a member", async () => {
    const { id, second } = await setup();

    await expect(k.revision(await args(id, 99999))).rejects.toMatchObject({
      status: 404,
    });
    await expect(
      k.revision(await args(id, second, { who: "member" })),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("restores the title and body, signs it, and goes to the record", async () => {
    const { id, first } = await setup();
    const a = await args(id, first, { fields: { _action: "restoreRevision" } });

    const result = (await k.restore(a)) as Response;

    expect(result.headers.get("location")).toBe(`${k.adminPath}/${id}`);
    expect(await k.current()).toMatchObject({ title: "First", body: "a\nb\n" });
    const revisions = await db.select().from(contentRevisions);
    expect(revisions).toHaveLength(4);
    expect(
      revisions.find((r) => r.title === "First" && r.authorUserId !== null)
        ?.authorUserId,
    ).toBe(a.editorId);
  });

  it("says so, and adds nothing, when the revision is the current version", async () => {
    const { id, third } = await setup();

    const result = await k.restore(
      await args(id, third, { fields: { _action: "restoreRevision" } }),
    );

    expect(result).toEqual({ error: "That is already the current version." });
    expect(await db.select().from(contentRevisions)).toHaveLength(3);
  });

  it("refuses a member, 404s a bad revision, and 400s a bad action", async () => {
    const { id, first } = await setup();

    await expect(
      k.restore(
        await args(id, first, {
          who: "member",
          fields: { _action: "restoreRevision" },
        }),
      ),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      k.restore(
        await args(id, 99999, { fields: { _action: "restoreRevision" } }),
      ),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      k.restore(await args(id, first, { fields: { _action: "nope" } })),
    ).rejects.toMatchObject({ status: 400 });
    expect(await k.current()).toMatchObject({ title: "Third" });
  });
});

describe("a revision that belongs to something else", () => {
  it("is a 404 through another record's address, and a post's through a page's", async () => {
    const [a, b] = await db
      .insert(pages)
      .values([
        { slug: "a", title: "A", body: "x" },
        { slug: "b", title: "B", body: "x" },
      ])
      .returning({ id: pages.id });
    const [post] = await db
      .insert(posts)
      .values({ slug: "p", title: "P", body: "x", publishedAt: new Date() })
      .returning({ id: posts.id });
    const ofB = await addRev("page", b.id, "B", "x", "2026-01-01T00:00:00Z");
    const ofPost = await addRev(
      "post",
      post.id,
      "P",
      "x",
      "2026-01-01T00:00:00Z",
    );

    for (const revisionId of [ofB, ofPost]) {
      const args = await makeArgs({
        pageId: String(a.id),
        revisionId: String(revisionId),
      });
      await expect(pageRevision(args)).rejects.toMatchObject({ status: 404 });
      await expect(
        pageRevisionAction(
          await makeArgs(
            { pageId: String(a.id), revisionId: String(revisionId) },
            { fields: { _action: "restoreRevision" } },
          ),
        ),
      ).rejects.toMatchObject({ status: 404 });
    }
    expect((await db.select().from(pages)).map((p) => p.body)).toEqual([
      "x",
      "x",
    ]);
  });
});
