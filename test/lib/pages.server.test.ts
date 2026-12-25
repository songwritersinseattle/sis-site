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
import { pages } from "~/lib/db/schema";
import { getPublishedPage } from "~/lib/pages.server";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

describe("getPublishedPage", () => {
  it("renders the markdown of a published page", async () => {
    await db.insert(pages).values({
      slug: "about",
      title: "About us",
      body: "We **sing**.\n\n### Who\n\nEveryone.\n",
    });

    const page = await getPublishedPage(db, "about");

    expect(page).toMatchObject({
      slug: "about",
      title: "About us",
      showTableOfContents: false,
    });
    expect(page?.html).toContain("<strong>sing</strong>");
    expect(page?.headings).toEqual([{ id: "who", text: "Who", depth: 3 }]);
  });

  it("serves relative images from the site root", async () => {
    await db.insert(pages).values({
      slug: "board",
      title: "Board",
      body: "![Jeff](images/Jeff_small.jpg)",
    });

    const page = await getPublishedPage(db, "board");

    expect(page?.html).toContain('src="/images/Jeff_small.jpg"');
  });

  it("passes on whether the page lists its headings", async () => {
    await db.insert(pages).values({
      slug: "faq",
      title: "FAQ",
      body: "### Q: Why?\n\nBecause.",
      showTableOfContents: true,
    });

    expect((await getPublishedPage(db, "faq"))?.showTableOfContents).toBe(true);
  });

  it("does not return a draft, or a page that isn't there", async () => {
    await db
      .insert(pages)
      .values({ slug: "soon", title: "Soon", published: false });

    expect(await getPublishedPage(db, "soon")).toBeUndefined();
    expect(await getPublishedPage(db, "nope")).toBeUndefined();
  });

  it("strips script from a page, like any markdown the site renders", async () => {
    await db.insert(pages).values({
      slug: "x",
      title: "X",
      body: "Hi <script>alert(1)</script>",
    });

    expect((await getPublishedPage(db, "x"))?.html).not.toContain("<script");
  });
});
