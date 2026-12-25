import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import { asc } from "drizzle-orm";
import {
  db,
  resetDb,
  rollbackDb,
  setupDb,
  stubDbTransactions,
  teardownDb,
} from "~/test/db";
import { navigationItems, pages } from "~/lib/db/schema";
import {
  createNavigationItem,
  deleteNavigationItem,
  getNavigationItem,
  getNavigationTree,
  listLinkablePages,
  moveNavigationItem,
  pageExists,
  updateNavigationItem,
  type NavigationItemValues,
} from "~/lib/navigationAdmin.server";

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

const linkValues = (
  label: string,
  parentId: number | null = null,
): NavigationItemValues => ({
  kind: "link",
  parentId,
  label,
  pageId: null,
  path: `/${label.toLowerCase()}`,
  audience: "everyone",
  icon: null,
  highlight: false,
});

const submenuValues = (label: string): NavigationItemValues => ({
  kind: "submenu",
  parentId: null,
  label,
  pageId: null,
  path: null,
  audience: "everyone",
  icon: null,
  highlight: false,
});

async function labelsIn(parentId: number | null) {
  const tree = await getNavigationTree(db);
  const level =
    parentId === null
      ? tree
      : tree.find((item) => item.id === parentId)!.children;
  return level.map((item) => item.label);
}

describe("createNavigationItem", () => {
  it("adds each item after the last one beside it", async () => {
    await createNavigationItem(linkValues("A"));
    await createNavigationItem(linkValues("B"));
    const { id: menu } = await createNavigationItem(submenuValues("Menu"));
    await createNavigationItem(linkValues("Inside 1", menu));
    await createNavigationItem(linkValues("Inside 2", menu));

    expect(await labelsIn(null)).toEqual(["A", "B", "Menu"]);
    expect(await labelsIn(menu)).toEqual(["Inside 1", "Inside 2"]);
  });

  it("refuses a link that has both a page and a path, via the table's check", async () => {
    const [page] = await db
      .insert(pages)
      .values({ slug: "about", title: "About", body: "x", published: true })
      .returning({ id: pages.id });

    await expect(
      createNavigationItem({ ...linkValues("Both"), pageId: page.id }),
    ).rejects.toThrow(/navigation_items/);
  });
});

describe("getNavigationTree", () => {
  it("nests submenu entries and shows the page each link goes to, published or not", async () => {
    const [live, draft] = await db
      .insert(pages)
      .values([
        { slug: "live", title: "Live", body: "x", published: true },
        { slug: "draft", title: "Draft", body: "x", published: false },
      ])
      .returning({ id: pages.id });
    const { id: menu } = await createNavigationItem(submenuValues("Menu"));
    await createNavigationItem({
      ...linkValues("x", menu),
      label: null,
      path: null,
      pageId: live.id,
    });
    await createNavigationItem({
      ...linkValues("y", null),
      label: "Hidden",
      path: null,
      pageId: draft.id,
    });

    const tree = await getNavigationTree(db);

    expect(tree.map((i) => i.label)).toEqual(["Menu", "Hidden"]);
    expect(tree[0].children[0].page).toEqual({
      title: "Live",
      slug: "live",
      published: true,
    });
    expect(tree[1].page).toMatchObject({ published: false });
    expect(tree[1].children).toEqual([]);
  });
});

describe("updateNavigationItem", () => {
  it("saves the fields and keeps the place", async () => {
    await createNavigationItem(linkValues("A"));
    const { id } = await createNavigationItem(linkValues("B"));
    await createNavigationItem(linkValues("C"));

    await updateNavigationItem(id, {
      ...linkValues("B2"),
      highlight: true,
      icon: "heart",
    });

    expect(await labelsIn(null)).toEqual(["A", "B2", "C"]);
    expect(await getNavigationItem(db, id)).toMatchObject({
      kind: "link",
      highlight: true,
      icon: "heart",
    });
  });

  it("puts an item moved into a submenu at the end of it", async () => {
    const { id: menu } = await createNavigationItem(submenuValues("Menu"));
    await createNavigationItem(linkValues("Inside", menu));
    const { id } = await createNavigationItem(linkValues("Mover"));

    await updateNavigationItem(id, linkValues("Mover", menu));

    expect(await labelsIn(null)).toEqual(["Menu"]);
    expect(await labelsIn(menu)).toEqual(["Inside", "Mover"]);
  });

  it("throws for an item that isn't there", async () => {
    await expect(updateNavigationItem(999999, linkValues("X"))).rejects.toThrow(
      /No navigation item 999999 to update/,
    );
  });
});

describe("moveNavigationItem", () => {
  it("swaps an item with the one before or after it", async () => {
    await createNavigationItem(linkValues("A"));
    const { id: b } = await createNavigationItem(linkValues("B"));
    await createNavigationItem(linkValues("C"));

    await moveNavigationItem(b, "up");
    expect(await labelsIn(null)).toEqual(["B", "A", "C"]);

    await moveNavigationItem(b, "down");
    await moveNavigationItem(b, "down");
    expect(await labelsIn(null)).toEqual(["A", "C", "B"]);
  });

  it("only moves among the items beside it", async () => {
    const { id: menu } = await createNavigationItem(submenuValues("Menu"));
    const { id: first } = await createNavigationItem(linkValues("1", menu));
    await createNavigationItem(linkValues("2", menu));
    await createNavigationItem(linkValues("Top"));

    await moveNavigationItem(first, "down");

    expect(await labelsIn(menu)).toEqual(["2", "1"]);
    expect(await labelsIn(null)).toEqual(["Menu", "Top"]);
  });

  it("does nothing at either end", async () => {
    const { id: a } = await createNavigationItem(linkValues("A"));
    const { id: b } = await createNavigationItem(linkValues("B"));

    await moveNavigationItem(a, "up");
    await moveNavigationItem(b, "down");

    expect(await labelsIn(null)).toEqual(["A", "B"]);
  });

  it("works when positions were left equal or with gaps", async () => {
    const rows = await db
      .insert(navigationItems)
      .values([
        { ...linkValues("A"), position: 5 },
        { ...linkValues("B"), position: 5 },
        { ...linkValues("C"), position: 9 },
      ])
      .returning({ id: navigationItems.id, label: navigationItems.label });
    const c = rows.find((r) => r.label === "C")!;

    await moveNavigationItem(c.id, "up");

    expect(await labelsIn(null)).toEqual(["A", "C", "B"]);
    expect(
      (
        await db
          .select({ position: navigationItems.position })
          .from(navigationItems)
          .orderBy(asc(navigationItems.position))
      ).map((r) => r.position),
    ).toEqual([0, 1, 2]);
  });

  it("throws for an item that isn't there", async () => {
    await expect(moveNavigationItem(999999, "up")).rejects.toThrow(
      /No navigation item 999999 to move/,
    );
  });
});

describe("deleteNavigationItem", () => {
  it("deletes a submenu with what is in it, and leaves the rest", async () => {
    const { id: menu } = await createNavigationItem(submenuValues("Menu"));
    await createNavigationItem(linkValues("Inside", menu));
    await createNavigationItem(linkValues("Top"));

    await deleteNavigationItem(menu);

    expect(await labelsIn(null)).toEqual(["Top"]);
    expect(await db.select().from(navigationItems)).toHaveLength(1);
  });
});

describe("page lookups", () => {
  it("lists pages by title and says whether one exists", async () => {
    const [b, a] = await db
      .insert(pages)
      .values([
        { slug: "b", title: "B", body: "x", published: false },
        { slug: "a", title: "A", body: "x", published: true },
      ])
      .returning({ id: pages.id });

    expect((await listLinkablePages(db)).map((p) => p.title)).toEqual([
      "A",
      "B",
    ]);
    expect(await pageExists(db, a.id)).toBe(true);
    expect(await pageExists(db, b.id + a.id + 1000)).toBe(false);
  });
});
