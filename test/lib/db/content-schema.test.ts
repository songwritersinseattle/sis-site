import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { eq, sql } from "drizzle-orm";
import {
  db,
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  insertTestUser,
  stubDbTransactions,
} from "~/test/db";
import {
  contentRevisions,
  navigationItems,
  pages,
  posts,
  taggings,
  terms,
} from "~/lib/db/schema";

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

/**
 * The database's own message, which drizzle wraps in a "Failed query". A
 * refused statement aborts the test's wrapping transaction, so it runs inside
 * a savepoint that is rolled back to.
 */
async function refusedWith(promise: () => Promise<unknown>) {
  await db.execute(sql`savepoint refusal`);
  try {
    await promise();
  } catch (e) {
    await db.execute(sql`rollback to savepoint refusal`);
    const cause = (e as { cause?: { message?: string } }).cause;
    return cause?.message ?? String(e);
  }
  await db.execute(sql`release savepoint refusal`);
  return null;
}

async function insertPage(slug = "about") {
  const [page] = await db
    .insert(pages)
    .values({ slug, title: "About" })
    .returning();
  return page;
}

describe("pages and posts", () => {
  it("default to a published page with no table of contents, and an empty body", async () => {
    const page = await insertPage();
    expect(page).toMatchObject({
      body: "",
      published: true,
      showTableOfContents: false,
    });
  });

  it("keep slugs unique", async () => {
    await insertPage("about");
    expect(await refusedWith(() => insertPage("about"))).toMatch(
      /pages_slug_unique/,
    );

    await db.insert(posts).values({ slug: "hello", title: "Hello" });
    expect(
      await refusedWith(() =>
        db.insert(posts).values({ slug: "hello", title: "Again" }),
      ),
    ).toMatch(/posts_slug_unique/);
  });

  it("make a post a draft until it has a publishedAt", async () => {
    const [post] = await db
      .insert(posts)
      .values({ slug: "draft", title: "Draft" })
      .returning();
    expect(post.publishedAt).toBeNull();
  });

  it("keep a post, crediting its legacy login, when its author is deleted", async () => {
    const authorId = await insertTestUser();
    await db.insert(posts).values({
      slug: "p",
      title: "P",
      authorUserId: authorId,
      legacyAuthorLogin: "charseawell",
    });

    await db.execute(`delete from "user" where id = '${authorId}'`);

    const [post] = await db.select().from(posts);
    expect(post).toMatchObject({
      authorUserId: null,
      legacyAuthorLogin: "charseawell",
    });
  });
});

describe("terms and taggings", () => {
  it("allow the same slug as a tag and as a category, but not twice as one", async () => {
    await db.insert(terms).values({ kind: "tag", slug: "nwme", name: "NWME" });
    await db
      .insert(terms)
      .values({ kind: "category", slug: "nwme", name: "NWME" });
    expect(
      await refusedWith(() =>
        db.insert(terms).values({ kind: "tag", slug: "nwme", name: "Other" }),
      ),
    ).toMatch(/terms_kind_slug_unique/);
  });

  it("refuse a kind that is neither", async () => {
    expect(
      await refusedWith(() =>
        db
          .insert(terms)
          .values({ kind: "series" as never, slug: "x", name: "X" }),
      ),
    ).toMatch(/terms_kind_valid/);
  });

  it("tag a record once with a term, and drop the tagging with the term", async () => {
    const [term] = await db
      .insert(terms)
      .values({ kind: "tag", slug: "contest", name: "Contest" })
      .returning();
    await db
      .insert(taggings)
      .values({ recordType: "post", recordId: 1, termId: term.id });

    expect(
      await refusedWith(() =>
        db
          .insert(taggings)
          .values({ recordType: "post", recordId: 1, termId: term.id }),
      ),
    ).toMatch(/taggings_record_term_unique/);

    await db.delete(terms).where(eq(terms.id, term.id));
    expect(await db.select().from(taggings)).toEqual([]);
  });

  it("refuse a tagging of something that isn't taggable", async () => {
    const [term] = await db
      .insert(terms)
      .values({ kind: "tag", slug: "t", name: "T" })
      .returning();
    expect(
      await refusedWith(() =>
        db.insert(taggings).values({
          recordType: "banner" as never,
          recordId: 1,
          termId: term.id,
        }),
      ),
    ).toMatch(/taggings_record_type_valid/);
  });
});

describe("content revisions", () => {
  it("outlive the record and its author", async () => {
    const authorId = await insertTestUser();
    const page = await insertPage();
    await db.insert(contentRevisions).values({
      recordType: "page",
      recordId: page.id,
      title: "About",
      body: "old",
      authorUserId: authorId,
    });

    await db.delete(pages).where(eq(pages.id, page.id));
    await db.execute(`delete from "user" where id = '${authorId}'`);

    const [revision] = await db.select().from(contentRevisions);
    expect(revision).toMatchObject({ body: "old", authorUserId: null });
  });

  it("refuse a record type that has no revisions", async () => {
    expect(
      await refusedWith(() =>
        db.insert(contentRevisions).values({
          recordType: "banner" as never,
          recordId: 1,
          title: "t",
          body: "b",
        }),
      ),
    ).toMatch(/content_revisions_record_type_valid/);
  });
});

describe("navigation items", () => {
  const link = (over: Partial<typeof navigationItems.$inferInsert> = {}) =>
    db.insert(navigationItems).values({
      position: 0,
      kind: "link",
      label: "Members",
      path: "/members",
      ...over,
    });

  it("accept each valid shape", async () => {
    const page = await insertPage();
    const [menu] = await db
      .insert(navigationItems)
      .values({ position: 0, kind: "submenu", label: "Community" })
      .returning();
    await link({ parentId: menu.id, position: 0 });
    await link({
      parentId: menu.id,
      position: 1,
      label: null,
      path: null,
      pageId: page.id,
    });
    await link({
      parentId: menu.id,
      position: 2,
      label: "About us",
      path: null,
      pageId: page.id,
    });
    await db
      .insert(navigationItems)
      .values({ parentId: menu.id, position: 3, kind: "divider" });
    await db.insert(navigationItems).values({
      parentId: menu.id,
      position: 4,
      kind: "heading",
      label: "Signed in as",
    });

    expect(await db.select().from(navigationItems)).toHaveLength(6);
  });

  it.each([
    [
      "a link to both a page and a path",
      async (pageId: number) => link({ pageId }),
    ],
    ["a link to neither", async () => link({ path: null })],
    ["a path link with no label", async () => link({ label: null })],
    [
      "a submenu with no label",
      async () => link({ kind: "submenu", label: null, path: null }),
    ],
    ["a submenu that links somewhere", async () => link({ kind: "submenu" })],
    ["a heading that links somewhere", async () => link({ kind: "heading" })],
    [
      "a divider with a label",
      async () => link({ kind: "divider", path: null }),
    ],
    ["an unknown kind", async () => link({ kind: "banner" as never })],
    ["an unknown audience", async () => link({ audience: "staff" as never })],
  ])("refuse %s", async (_name, make) => {
    const page = await insertPage();
    expect(await refusedWith(() => make(page.id))).toMatch(/navigation_items_/);
    expect(await db.select().from(navigationItems)).toEqual([]);
  });

  it("delete what is in a submenu with it", async () => {
    const [menu] = await db
      .insert(navigationItems)
      .values({ position: 0, kind: "submenu", label: "Community" })
      .returning();
    await link({ parentId: menu.id });

    await db.delete(navigationItems).where(eq(navigationItems.id, menu.id));

    expect(await db.select().from(navigationItems)).toEqual([]);
  });

  it("refuse to delete a page the menu links to", async () => {
    const page = await insertPage();
    await link({ path: null, label: null, pageId: page.id });

    expect(
      await refusedWith(() => db.delete(pages).where(eq(pages.id, page.id))),
    ).toMatch(/navigation_items_page_id_pages_id_fk/);
  });
});
