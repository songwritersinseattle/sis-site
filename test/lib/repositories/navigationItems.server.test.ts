import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";
import * as repo from "~/lib/repositories/navigationItems.server";
import { insertPage } from "~/lib/repositories/pages.server";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

const item = (
  label: string,
  position: number,
  values: { parentId?: number; pageId?: number } = {},
) =>
  repo.insertItem(db, {
    kind: "link",
    label,
    position,
    audience: "everyone",
    ...(values.pageId === undefined ? { path: "/x" } : {}),
    ...values,
  });

describe("navigationItems repository", () => {
  it("orders items, finds the end of a menu and counts page links", async () => {
    const page = await insertPage(db, {
      slug: "about",
      title: "About",
      body: "",
    });
    const second = await item("second", 1, { pageId: page.id });
    const first = await item("first", 0);

    expect(
      (await repo.listItemsWithPages(db)).map((r) => [
        r.item.label,
        r.pageSlug,
      ]),
    ).toEqual([
      ["first", null],
      ["second", "about"],
    ]);
    expect((await repo.listSiblings(db, null)).map((s) => s.id)).toEqual([
      first.id,
      second.id,
    ]);
    expect(await repo.findEndPosition(db, null)).toBe(2);
    expect(await repo.findEndPosition(db, first.id)).toBe(0);
    expect(await repo.countItemsOfPage(db, page.id)).toBe(1);
    expect(await repo.countItemsByPage(db)).toEqual([
      { pageId: page.id, count: 1 },
    ]);
  });

  it("updates, repositions and deletes one item", async () => {
    const a = await item("a", 0);
    const b = await item("b", 1);

    await repo.updateItemById(db, a.id, { label: "z" });
    await repo.updateSiblingPosition(db, a.id, null, 5);
    await repo.updateSiblingPosition(db, a.id, b.id, 9);
    expect(await repo.findItemById(db, a.id)).toMatchObject({
      label: "z",
      position: 5,
    });

    await repo.deleteItemById(db, a.id);
    expect(await repo.findItemById(db, a.id)).toBeUndefined();
    expect(await repo.findItemById(db, b.id)).toBeDefined();
  });
});
