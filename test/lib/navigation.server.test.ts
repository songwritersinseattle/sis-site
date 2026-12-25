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
import { navigationItems, pages } from "~/lib/db/schema";
import { getNavigation } from "~/lib/navigation.server";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

async function addPage(slug: string, title: string, published = true) {
  const [page] = await db
    .insert(pages)
    .values({ slug, title, published })
    .returning();
  return page;
}

type NewItem = typeof navigationItems.$inferInsert;
async function addItem(values: NewItem) {
  const [item] = await db.insert(navigationItems).values(values).returning();
  return item;
}

describe("getNavigation", () => {
  it("is empty when the menu is", async () => {
    expect(await getNavigation(db)).toEqual({ items: [] });
  });

  it("links a page by its slug and title, or by the label the menu gives it", async () => {
    const about = await addPage("about", "About SiS");
    const faq = await addPage("faq", "FAQ");
    await addItem({ kind: "link", position: 0, pageId: about.id });
    await addItem({
      kind: "link",
      position: 1,
      pageId: faq.id,
      label: "Questions",
    });

    expect(await getNavigation(db)).toEqual({
      items: [
        { type: "link", page: { slug: "about", title: "About SiS" } },
        {
          type: "link",
          page: { slug: "faq", title: "FAQ" },
          title: "Questions",
        },
      ],
    });
  });

  it("builds submenus with their links, dividers and headings, each in its own order", async () => {
    const menu = await addItem({ kind: "submenu", position: 1, label: "More" });
    await addItem({ kind: "link", position: 0, label: "Home", path: "/" });
    await addItem({
      kind: "link",
      position: 0,
      parentId: menu.id,
      label: "Blog",
      path: "/posts",
      icon: "pencil",
    });
    await addItem({ kind: "divider", position: 1, parentId: menu.id });
    await addItem({
      kind: "heading",
      position: 2,
      parentId: menu.id,
      label: "Elsewhere",
    });
    await addItem({
      kind: "link",
      position: 3,
      parentId: menu.id,
      label: "Donate",
      path: "/donations",
      highlight: true,
    });

    expect(await getNavigation(db)).toEqual({
      items: [
        { type: "link", path: "/", title: "Home" },
        {
          type: "submenu",
          title: "More",
          links: [
            { path: "/posts", title: "Blog", icon: "pencil" },
            { type: "divider" },
            { type: "heading", title: "Elsewhere" },
            { path: "/donations", title: "Donate", highlight: true },
          ],
        },
      ],
    });
  });

  it("keeps what only members see, marked, for the bar to hide", async () => {
    const menu = await addItem({
      kind: "submenu",
      position: 0,
      label: "Members",
      audience: "members",
    });
    await addItem({
      kind: "link",
      position: 0,
      parentId: menu.id,
      label: "My Events",
      path: "/events/upcoming?show=mine",
      audience: "members",
    });

    expect(await getNavigation(db)).toEqual({
      items: [
        {
          type: "submenu",
          title: "Members",
          audience: "members",
          links: [
            {
              path: "/events/upcoming?show=mine",
              title: "My Events",
              audience: "members",
            },
          ],
        },
      ],
    });
  });

  it("leaves out a link to a page that isn't published", async () => {
    const draft = await addPage("soon", "Soon", false);
    const live = await addPage("live", "Live");
    const menu = await addItem({
      kind: "submenu",
      position: 1,
      label: "Pages",
    });
    await addItem({ kind: "link", position: 0, pageId: draft.id });
    await addItem({
      kind: "link",
      position: 0,
      parentId: menu.id,
      pageId: draft.id,
    });
    await addItem({
      kind: "link",
      position: 1,
      parentId: menu.id,
      pageId: live.id,
    });

    expect(await getNavigation(db)).toEqual({
      items: [
        {
          type: "submenu",
          title: "Pages",
          links: [{ page: { slug: "live", title: "Live" } }],
        },
      ],
    });
  });

  it("ignores an icon the bar doesn't have, rather than failing the page", async () => {
    await addItem({
      kind: "link",
      position: 0,
      label: "Odd",
      path: "/odd",
      icon: "no-such-icon",
    });

    expect(await getNavigation(db)).toEqual({
      items: [{ type: "link", path: "/odd", title: "Odd" }],
    });
  });
});
