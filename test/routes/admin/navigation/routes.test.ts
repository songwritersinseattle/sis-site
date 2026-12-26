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
} from "~/routes/admin/navigation/index";
import {
  action as newAction,
  loader as newLoader,
} from "~/routes/admin/navigation/new";
import {
  action as showAction,
  loader as showLoader,
} from "~/routes/admin/navigation/show";
import { userContext } from "~/lib/auth-context";
import { readDbContext } from "~/lib/db-context";
import { navigationItems, pages } from "~/lib/db/schema";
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
  query = "",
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
    request: new Request(`http://localhost/admin/cms/navigation${query}`, {
      method: fields ? "POST" : "GET",
      body: fields ? new URLSearchParams(fields) : undefined,
    }),
    params,
    context,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

async function insertPage(slug = "about", published = true) {
  const [page] = await db
    .insert(pages)
    .values({ slug, title: slug.toUpperCase(), body: "x", published })
    .returning({ id: pages.id });
  return page.id;
}

async function insertItem(
  values: Partial<typeof navigationItems.$inferInsert> & { position: number },
) {
  const [row] = await db
    .insert(navigationItems)
    .values({
      kind: "link",
      label: "Item",
      path: "/item",
      ...values,
    })
    .returning({ id: navigationItems.id });
  return row.id;
}

async function labels(parentId: number | null = null) {
  const rows = await db.select().from(navigationItems);
  return rows
    .filter((r) => r.parentId === parentId)
    .sort((a, b) => a.position - b.position)
    .map((r) => r.label);
}

const linkFields = {
  _action: "createItem",
  kind: "link",
  label: "Events",
  target: "path",
  pageId: "",
  path: "/events",
  audience: "everyone",
  icon: "",
  highlight: "false",
  parentId: "",
};

const updateFields = { ...linkFields, _action: "updateItem" };

async function redirectOf(promise: Promise<unknown>) {
  const result = await promise;
  expect(result).toBeInstanceOf(Response);
  return (result as Response).headers.get("location");
}

describe("admin/navigation index", () => {
  it("loads the menu as a tree", async () => {
    const menu = await insertItem({
      position: 0,
      kind: "submenu",
      label: "Menu",
      path: null,
    });
    await insertItem({ position: 0, parentId: menu, label: "Inside" });
    await insertItem({ position: 1, label: "Top" });

    const { items } = await indexLoader(await makeArgs({}));

    expect(items.map((i) => i.label)).toEqual(["Menu", "Top"]);
    expect(items[0].children.map((i) => i.label)).toEqual(["Inside"]);
  });

  it("moves an item up or down", async () => {
    await insertItem({ position: 0, label: "A" });
    const b = await insertItem({ position: 1, label: "B" });

    expect(
      await indexAction(
        await makeArgs(
          {},
          { _action: "moveItem", id: String(b), direction: "up" },
        ),
      ),
    ).toEqual({ ok: true });

    expect(await labels()).toEqual(["B", "A"]);
  });

  it("deletes a submenu and what is in it", async () => {
    const menu = await insertItem({
      position: 0,
      kind: "submenu",
      label: "Menu",
      path: null,
    });
    await insertItem({ position: 0, parentId: menu, label: "Inside" });
    await insertItem({ position: 1, label: "Top" });

    await indexAction(
      await makeArgs({}, { _action: "deleteItem", id: String(menu) }),
    );

    expect(await labels()).toEqual(["Top"]);
    expect(await db.select().from(navigationItems)).toHaveLength(1);
  });

  it("refuses a member, and 404s or 400s a bad request", async () => {
    const id = await insertItem({ position: 0 });

    for (const _action of ["moveItem", "deleteItem"]) {
      await expect(
        indexAction(
          await makeArgs(
            {},
            { _action, id: String(id), direction: "up" },
            "member",
          ),
        ),
      ).rejects.toMatchObject({ status: 403 });
    }
    await expect(
      indexAction(await makeArgs({}, { _action: "deleteItem", id: "99999" })),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      indexAction(
        await makeArgs(
          {},
          { _action: "moveItem", id: String(id), direction: "left" },
        ),
      ),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      indexAction(await makeArgs({}, { _action: "deleteItem", id: "x" })),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      indexAction(await makeArgs({}, { _action: "nope", id: String(id) })),
    ).rejects.toMatchObject({ status: 400 });
    expect(await labels()).toEqual(["Item"]);
  });
});

describe("admin/navigation new", () => {
  it("loads the pages, and the submenu being added to", async () => {
    await insertPage("about");
    const menu = await insertItem({
      position: 0,
      kind: "submenu",
      label: "Menu",
      path: null,
    });

    const top = await newLoader(await makeArgs({}));
    const inside = await newLoader(
      await makeArgs({}, undefined, "superadmin", `?parent=${menu}`),
    );

    expect(top.parent).toBeNull();
    expect(top.pages.map((p) => p.slug)).toEqual(["about"]);
    expect(inside.parent).toEqual({ id: menu, label: "Menu" });
  });

  it("404s a parent that isn't a submenu", async () => {
    const link = await insertItem({ position: 0 });

    await expect(
      newLoader(await makeArgs({}, undefined, "superadmin", `?parent=${link}`)),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      newLoader(await makeArgs({}, undefined, "superadmin", "?parent=99999")),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("adds a link to an address at the end, and goes back to the list", async () => {
    await insertItem({ position: 0, label: "First" });

    const location = await redirectOf(
      newAction(
        await makeArgs({}, { ...linkFields, highlight: "true", icon: "heart" }),
      ),
    );

    expect(location).toBe("/admin/cms/navigation");
    expect(await labels()).toEqual(["First", "Events"]);
    expect(
      (await db.select().from(navigationItems)).find(
        (r) => r.label === "Events",
      ),
    ).toMatchObject({
      kind: "link",
      path: "/events",
      pageId: null,
      highlight: true,
      icon: "heart",
      audience: "everyone",
    });
  });

  it("adds a link to a page, with its title when the label is blank", async () => {
    const pageId = await insertPage();

    await newAction(
      await makeArgs(
        {},
        {
          ...linkFields,
          target: "page",
          pageId: String(pageId),
          label: "",
          path: "ignored",
        },
      ),
    );

    expect(await db.select().from(navigationItems)).toMatchObject([
      { kind: "link", pageId, path: null, label: null },
    ]);
  });

  it("adds a submenu, and a link, heading and divider inside it", async () => {
    await newAction(
      await makeArgs(
        {},
        { ...linkFields, kind: "submenu", label: "Menu", audience: "members" },
      ),
    );
    const menu = (await db.select().from(navigationItems))[0].id;
    const inside = { ...linkFields, parentId: String(menu) };

    await newAction(await makeArgs({}, inside));
    await newAction(
      await makeArgs({}, { ...inside, kind: "heading", label: "Group" }),
    );
    await newAction(
      await makeArgs(
        {},
        { ...inside, kind: "divider", label: "ignored", path: "/x" },
      ),
    );

    expect(await labels(menu)).toEqual(["Events", "Group", null]);
    const rows = await db.select().from(navigationItems);
    expect(rows.find((r) => r.id === menu)).toMatchObject({
      audience: "members",
    });
    expect(rows.find((r) => r.kind === "divider")).toMatchObject({
      label: null,
      path: null,
      pageId: null,
    });
    // A heading has no audience or address of its own.
    expect(rows.find((r) => r.kind === "heading")).toMatchObject({
      audience: "everyone",
      path: null,
    });
  });

  it("refuses what the form needs more of, creating nothing", async () => {
    const menu = await insertItem({
      position: 0,
      kind: "submenu",
      label: "Menu",
      path: null,
    });
    const cases: [Record<string, string>, RegExp][] = [
      [{ path: "  " }, /Path or address is required/],
      [{ path: "events" }, /A path starts with a slash/],
      [{ path: "//evil.example" }, /A path starts with a slash/],
      [{ label: "" }, /Label is required for a link to an address/],
      [{ target: "page", pageId: "" }, /Pick the page to link to/],
      [{ icon: "skull" }, /icon isn't one the menu has/],
      [{ kind: "submenu", label: "" }, /Label is required/],
      [{ kind: "submenu", parentId: String(menu) }, /can't go inside another/],
      [{ kind: "heading" }, /go inside a submenu/],
      [{ kind: "divider" }, /go inside a submenu/],
      [{ parentId: "99999" }, /submenu doesn't exist any more/],
      [{ target: "page", pageId: "99999" }, /page doesn't exist any more/],
    ];

    for (const [change, message] of cases) {
      expect(
        await newAction(await makeArgs({}, { ...linkFields, ...change })),
      ).toEqual({ error: expect.stringMatching(message) });
    }
    expect(await db.select().from(navigationItems)).toHaveLength(1);
  });

  it("400s a kind or audience that isn't one of ours, and a bad action", async () => {
    await expect(
      newAction(await makeArgs({}, { ...linkFields, kind: "banner" })),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      newAction(await makeArgs({}, { ...linkFields, audience: "admins" })),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      newAction(await makeArgs({}, { ...linkFields, _action: "x" })),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("refuses a member", async () => {
    await expect(
      newAction(await makeArgs({}, linkFields, "member")),
    ).rejects.toMatchObject({ status: 403 });
    expect(await db.select().from(navigationItems)).toEqual([]);
  });
});

describe("admin/navigation show", () => {
  it("loads a link to a page, a link to an address and a divider", async () => {
    const pageId = await insertPage();
    const menu = await insertItem({
      position: 0,
      kind: "submenu",
      label: "Menu",
      path: null,
    });
    const toPage = await insertItem({
      position: 0,
      parentId: menu,
      label: null,
      path: null,
      pageId,
      audience: "members",
    });
    const toPath = await insertItem({
      position: 1,
      label: "Events",
      path: "/events",
      highlight: true,
    });
    const divider = await insertItem({
      position: 1,
      parentId: menu,
      kind: "divider",
      label: null,
      path: null,
    });

    const page = await showLoader(await makeArgs({ itemId: String(toPage) }));
    const path = await showLoader(await makeArgs({ itemId: String(toPath) }));
    const line = await showLoader(await makeArgs({ itemId: String(divider) }));

    expect(page.initialValues).toMatchObject({
      kind: "link",
      target: "page",
      pageId: String(pageId),
      audience: "members",
      parentId: String(menu),
    });
    expect(page.submenus).toEqual([{ id: menu, label: "Menu" }]);
    expect(path.initialValues).toMatchObject({
      target: "path",
      path: "/events",
      highlight: true,
      parentId: "",
    });
    expect(line.kind).toBe("divider");
  });

  it("404s a missing item and refuses a member", async () => {
    const id = await insertItem({ position: 0 });

    await expect(
      showLoader(await makeArgs({ itemId: "99999" })),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      showLoader(await makeArgs({ itemId: "abc" })),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      showLoader(await makeArgs({ itemId: String(id) }, undefined, "member")),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      showAction(
        await makeArgs({ itemId: String(id) }, updateFields, "member"),
      ),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("saves a link's fields and keeps its place", async () => {
    await insertItem({ position: 0, label: "A" });
    const id = await insertItem({ position: 1, label: "B" });
    await insertItem({ position: 2, label: "C" });

    const result = await showAction(
      await makeArgs(
        { itemId: String(id) },
        {
          ...updateFields,
          label: "B2",
          path: "https://example.com/b",
          highlight: "true",
        },
      ),
    );

    expect(result).toEqual({ ok: true });
    expect(await labels()).toEqual(["A", "B2", "C"]);
    expect(
      (await db.select().from(navigationItems)).find((r) => r.id === id),
    ).toMatchObject({ path: "https://example.com/b", highlight: true });
  });

  it("switches a link from an address to a page, clearing the address", async () => {
    const pageId = await insertPage();
    const id = await insertItem({ position: 0 });

    await showAction(
      await makeArgs(
        { itemId: String(id) },
        { ...updateFields, target: "page", pageId: String(pageId), label: "" },
      ),
    );

    expect((await db.select().from(navigationItems))[0]).toMatchObject({
      pageId,
      path: null,
      label: null,
    });
  });

  it("never changes the kind, whatever is sent", async () => {
    const id = await insertItem({ position: 0 });

    await showAction(
      await makeArgs(
        { itemId: String(id) },
        { ...updateFields, kind: "submenu" },
      ),
    );

    expect((await db.select().from(navigationItems))[0].kind).toBe("link");
  });

  it("moves a link into a submenu, at the end, and back to the top", async () => {
    const menu = await insertItem({
      position: 0,
      kind: "submenu",
      label: "Menu",
      path: null,
    });
    await insertItem({ position: 0, parentId: menu, label: "Inside" });
    const id = await insertItem({ position: 1, label: "Mover" });

    await showAction(
      await makeArgs(
        { itemId: String(id) },
        { ...updateFields, label: "Mover", parentId: String(menu) },
      ),
    );
    expect(await labels(menu)).toEqual(["Inside", "Mover"]);

    await showAction(
      await makeArgs(
        { itemId: String(id) },
        { ...updateFields, label: "Mover", parentId: "" },
      ),
    );
    expect(await labels()).toEqual(["Menu", "Mover"]);
  });

  it("keeps a heading where it is, whatever parent is sent", async () => {
    const menu = await insertItem({
      position: 0,
      kind: "submenu",
      label: "Menu",
      path: null,
    });
    const heading = await insertItem({
      position: 0,
      parentId: menu,
      kind: "heading",
      label: "Group",
      path: null,
    });

    await showAction(
      await makeArgs(
        { itemId: String(heading) },
        { ...updateFields, kind: "heading", label: "Renamed", parentId: "" },
      ),
    );

    expect(
      (await db.select().from(navigationItems)).find((r) => r.id === heading),
    ).toMatchObject({
      label: "Renamed",
      parentId: menu,
    });
  });

  it("refuses what is wrong, saving nothing", async () => {
    const id = await insertItem({ position: 0 });
    const cases: [Record<string, string>, RegExp][] = [
      [{ label: "" }, /Label is required for a link to an address/],
      [{ parentId: "99999" }, /submenu doesn't exist any more/],
      [{ parentId: String(id) }, /submenu doesn't exist any more/],
      [{ target: "page", pageId: "99999" }, /page doesn't exist any more/],
    ];

    for (const [change, message] of cases) {
      expect(
        await showAction(
          await makeArgs(
            { itemId: String(id) },
            { ...updateFields, ...change },
          ),
        ),
      ).toEqual({ error: expect.stringMatching(message) });
    }
    expect((await db.select().from(navigationItems))[0].label).toBe("Item");
  });

  it("400s a bad action", async () => {
    const id = await insertItem({ position: 0 });
    await expect(
      showAction(
        await makeArgs(
          { itemId: String(id) },
          { ...updateFields, _action: "nope" },
        ),
      ),
    ).rejects.toMatchObject({ status: 400 });
  });
});
