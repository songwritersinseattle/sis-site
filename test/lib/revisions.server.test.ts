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
import {
  getRevision,
  listRevisions,
  restoreRevision,
} from "~/lib/contentAdmin.server";
import { contentRevisions, pages, posts, user } from "~/lib/db/schema";

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

async function insertPage(title = "About", body = "now") {
  const [page] = await db
    .insert(pages)
    .values({ slug: title.toLowerCase(), title, body, published: false })
    .returning({ id: pages.id });
  return page.id;
}

async function insertPost() {
  const [post] = await db
    .insert(posts)
    .values({
      slug: "hello",
      title: "Hello",
      body: "now",
      publishedAt: new Date("2026-03-01T00:00:00Z"),
      authorName: "Char",
    })
    .returning({ id: posts.id });
  return post.id;
}

async function addRev(
  recordType: "page" | "post",
  recordId: number,
  title: string,
  body: string,
  createdAt: string,
  authorUserId: string | null = null,
) {
  const [row] = await db
    .insert(contentRevisions)
    .values({
      recordType,
      recordId,
      title,
      body,
      createdAt: new Date(createdAt),
      authorUserId,
    })
    .returning({ id: contentRevisions.id });
  return row.id;
}

describe("listRevisions and getRevision", () => {
  it("lists one record's revisions newest first, with who saved each", async () => {
    const editor = await insertTestUser();
    // Named here: the helper numbers its users across every file a worker runs.
    await db.update(user).set({ name: "Ed Itor" }).where(eq(user.id, editor));
    const id = await insertPage();
    const other = await insertPage("Other");
    const first = await addRev("page", id, "v1", "one", "2026-01-01T00:00:00Z");
    const second = await addRev(
      "page",
      id,
      "v2",
      "two",
      "2026-02-01T00:00:00Z",
      editor,
    );
    await addRev("page", other, "elsewhere", "x", "2026-03-01T00:00:00Z");
    await addRev("post", id, "a post's", "x", "2026-03-01T00:00:00Z");

    const list = await listRevisions(db, "page", id);

    expect(list.map((r) => [r.id, r.title, r.authorName])).toEqual([
      [second, "v2", "Ed Itor"],
      [first, "v1", null],
    ]);
  });

  it("gets a revision only through its own record", async () => {
    const id = await insertPage();
    const other = await insertPage("Other");
    const rev = await addRev("page", id, "v1", "one", "2026-01-01T00:00:00Z");

    expect(await getRevision(db, "page", id, rev)).toMatchObject({
      title: "v1",
    });
    expect(await getRevision(db, "page", other, rev)).toBeUndefined();
    expect(await getRevision(db, "post", id, rev)).toBeUndefined();
  });
});

describe("restoreRevision", () => {
  it("puts a page's title and body back, as a new revision by the editor", async () => {
    const editor = await insertTestUser();
    const id = await insertPage("Changed", "new text");
    const old = await addRev(
      "page",
      id,
      "Original",
      "old text",
      "2026-01-01T00:00:00Z",
    );
    await addRev("page", id, "Changed", "new text", "2026-02-01T00:00:00Z");

    expect(await restoreRevision("page", id, old, editor)).toBe(true);

    expect((await db.select().from(pages))[0]).toMatchObject({
      title: "Original",
      body: "old text",
      slug: "changed",
      published: false,
    });
    const list = await listRevisions(db, "page", id);
    expect(list).toHaveLength(3);
    expect(list[0]).toMatchObject({ title: "Original", body: "old text" });
    expect(
      (
        await db
          .select()
          .from(contentRevisions)
          .where(eq(contentRevisions.id, list[0].id))
      )[0].authorUserId,
    ).toBe(editor);
  });

  it("restores a post's title and body and nothing else about it", async () => {
    const editor = await insertTestUser();
    const id = await insertPost();
    const old = await addRev(
      "post",
      id,
      "Old title",
      "old body",
      "2026-01-01T00:00:00Z",
    );

    await restoreRevision("post", id, old, editor);

    expect((await db.select().from(posts))[0]).toMatchObject({
      title: "Old title",
      body: "old body",
      slug: "hello",
      authorName: "Char",
      publishedAt: new Date("2026-03-01T00:00:00Z"),
    });
  });

  it("does nothing, and adds no revision, when the record already matches", async () => {
    const editor = await insertTestUser();
    const id = await insertPage("About", "now");
    const rev = await addRev(
      "page",
      id,
      "About",
      "now",
      "2026-01-01T00:00:00Z",
    );

    expect(await restoreRevision("page", id, rev, editor)).toBe(false);

    expect(await listRevisions(db, "page", id)).toHaveLength(1);
  });

  it("throws for another record's revision, and for a missing record", async () => {
    const editor = await insertTestUser();
    const id = await insertPage();
    const other = await insertPage("Other");
    const rev = await addRev("page", other, "x", "y", "2026-01-01T00:00:00Z");

    await expect(restoreRevision("page", id, rev, editor)).rejects.toThrow(
      /No revision .* of page .* to restore/,
    );
    const orphan = await addRev(
      "page",
      999999,
      "x",
      "y",
      "2026-01-01T00:00:00Z",
    );
    await expect(
      restoreRevision("page", 999999, orphan, editor),
    ).rejects.toThrow(/No page 999999 to restore a revision of/);
  });
});
