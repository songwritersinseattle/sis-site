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
  contentRevisions,
  navigationItems,
  pages,
  posts,
} from "~/lib/db/schema";
import { isSlugTakenError } from "~/lib/contentAdmin.server";
import {
  createPage,
  deletePage,
  findLinksToSlug,
  getPage,
  listPages,
  updatePage,
  type PageValues,
} from "~/lib/pageAdmin.server";

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

const values: PageValues = {
  slug: "about",
  title: "About us",
  body: "We sing.",
  published: true,
  showTableOfContents: false,
};

const revisionsOf = (id: number) =>
  db
    .select()
    .from(contentRevisions)
    .where(eq(contentRevisions.recordId, id))
    .orderBy(contentRevisions.id);

describe("createPage", () => {
  it("stores the page and a first revision signed by who saved it", async () => {
    const userId = await insertTestUser();

    const { id } = await createPage(values, userId);

    expect(await getPage(db, id)).toMatchObject(values);
    expect(await revisionsOf(id)).toMatchObject([
      {
        recordType: "page",
        title: "About us",
        body: "We sing.",
        authorUserId: userId,
      },
    ]);
  });

  it("fails on a slug that is taken, and says so with isSlugTakenError", async () => {
    const userId = await insertTestUser();
    await createPage(values, userId);

    const error = await createPage(values, userId).then(
      () => undefined,
      (e: unknown) => e,
    );

    expect(error).toBeDefined();
    expect(isSlugTakenError(error)).toBe(true);
    // Nothing from the failed attempt: one page, one revision.
    expect(await db.select().from(pages)).toHaveLength(1);
    expect(await db.select().from(contentRevisions)).toHaveLength(1);
  });
});

describe("isSlugTakenError", () => {
  it("is false for other errors", () => {
    expect(isSlugTakenError(new Error("boom"))).toBe(false);
    expect(isSlugTakenError("not an error")).toBe(false);
    expect(
      isSlugTakenError(
        new Error("wrapped", {
          cause: Object.assign(new Error("other"), {
            code: "23505",
            constraint: "users_email_unique",
          }),
        }),
      ),
    ).toBe(false);
  });

  it("finds the database error under the wrapper's cause", () => {
    const driverError = Object.assign(new Error("duplicate key"), {
      code: "23505",
      constraint: "pages_slug_unique",
    });
    expect(
      isSlugTakenError(new Error("Failed query", { cause: driverError })),
    ).toBe(true);
  });
});

describe("updatePage", () => {
  it("saves the page and adds a revision when the title or body changed", async () => {
    const userId = await insertTestUser();
    const { id } = await createPage(values, userId);
    const editor = await insertTestUser();

    await updatePage(id, { ...values, body: "We sing **loudly**." }, editor);

    expect(await getPage(db, id)).toMatchObject({
      body: "We sing **loudly**.",
    });
    const revisions = await revisionsOf(id);
    expect(revisions.map((r) => [r.body, r.authorUserId])).toEqual([
      ["We sing.", userId],
      ["We sing **loudly**.", editor],
    ]);
  });

  it("adds no revision when only the slug or a setting changed", async () => {
    const userId = await insertTestUser();
    const { id } = await createPage(values, userId);

    await updatePage(
      id,
      {
        ...values,
        slug: "about-us",
        published: false,
        showTableOfContents: true,
      },
      userId,
    );

    expect(await getPage(db, id)).toMatchObject({
      slug: "about-us",
      published: false,
      showTableOfContents: true,
    });
    expect(await revisionsOf(id)).toHaveLength(1);
  });

  it("keeps the cover image, which the form doesn't edit", async () => {
    const userId = await insertTestUser();
    const [page] = await db
      .insert(pages)
      .values({ ...values, coverImage: "Wanz.jpg" })
      .returning({ id: pages.id });

    await updatePage(page.id, { ...values, title: "New" }, userId);

    expect((await getPage(db, page.id))?.coverImage).toBe("Wanz.jpg");
  });

  it("fails loudly for a page that isn't there", async () => {
    const userId = await insertTestUser();
    await expect(updatePage(999999, values, userId)).rejects.toThrow(
      "No page 999999 to update",
    );
  });
});

describe("deletePage", () => {
  it("deletes a page and keeps its revisions", async () => {
    const userId = await insertTestUser();
    const { id } = await createPage(values, userId);

    expect(await deletePage(id)).toEqual({ deleted: true });

    expect(await getPage(db, id)).toBeUndefined();
    expect(await revisionsOf(id)).toHaveLength(1);
  });

  it("refuses while the menu links to the page, and says how many entries", async () => {
    const userId = await insertTestUser();
    const { id } = await createPage(values, userId);
    await db.insert(navigationItems).values([
      { kind: "link", position: 0, pageId: id },
      { kind: "link", position: 1, pageId: id },
    ]);

    expect(await deletePage(id)).toEqual({ deleted: false, menuItemCount: 2 });
    expect(await getPage(db, id)).toBeDefined();
  });
});

describe("listPages", () => {
  it("lists pages by title with how many menu entries use each", async () => {
    const userId = await insertTestUser();
    const { id: zebra } = await createPage(
      { ...values, slug: "z", title: "Zebra" },
      userId,
    );
    await createPage(
      { ...values, slug: "a", title: "Apple", published: false },
      userId,
    );
    await db
      .insert(navigationItems)
      .values({ kind: "link", position: 0, pageId: zebra });

    const list = await listPages(db);

    expect(list.map((p) => [p.title, p.published, p.menuItemCount])).toEqual([
      ["Apple", false, 0],
      ["Zebra", true, 1],
    ]);
  });
});

describe("findLinksToSlug", () => {
  async function insertPage(slug: string, body: string) {
    const [row] = await db
      .insert(pages)
      .values({ slug, title: `Page ${slug}`, body })
      .returning({ id: pages.id });
    return row.id;
  }

  it.each([
    ["a markdown link", "See [us](/about)."],
    ["a link with a fragment", "See [us](/about#team)."],
    ["a link with a query", "See [us](/about?x=1)."],
    ["a link with a title", 'See [us](/about "About").'],
    ["an href", 'See <a href="/about">us</a>.'],
    ["a link under a sub-path", "See [us](/about/team)."],
    [
      "an absolute link to this site",
      "See [us](https://www.songwritersinseattle.com/about).",
    ],
  ])("finds %s", async (_name, body) => {
    const linker = await insertPage("other", body);

    const found = await findLinksToSlug(db, "about");

    expect(found.pages.map((p) => p.id)).toEqual([linker]);
  });

  it.each([
    ["a longer slug", "See [us](/about-us)."],
    ["a longer slug with an underscore", "See [us](/about_us)."],
    ["the slug as plain text", "Read about it at /about."],
    ["the same slug on another site", "See [us](https://example.com/about)."],
    ["an image", "![about](images/about.jpg)"],
  ])("ignores %s", async (_name, body) => {
    await insertPage("other", body);

    const found = await findLinksToSlug(db, "about");

    expect(found).toEqual({ pages: [], posts: [] });
  });

  it("leaves out the page itself, and includes posts", async () => {
    const self = await insertPage("about", "Back to [us](/about).");
    await db.insert(posts).values({
      slug: "news",
      title: "News",
      body: "Meet [us](/about).",
    });

    const found = await findLinksToSlug(db, "about", self);

    expect(found.pages).toEqual([]);
    expect(found.posts.map((p) => p.title)).toEqual(["News"]);
  });
});
