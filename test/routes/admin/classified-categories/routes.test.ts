import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import {
  action as indexAction,
  loader as indexLoader,
} from "~/routes/admin/classified-categories/index";
import {
  action as showAction,
  loader as showLoader,
} from "~/routes/admin/classified-categories/show";
import { readDbContext } from "~/lib/db-context";
import { classifiedAds, classifiedCategories } from "~/lib/db/schema";
import {
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  stubDbTransactions,
  db,
  insertTestUser,
} from "~/test/db";

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

function makeArgs(
  params: Record<string, string>,
  fields?: Record<string, string> | [string, string][],
) {
  const context = new Map();
  context.set(readDbContext, db);
  return {
    request: new Request("http://localhost/admin/classifieds/categories", {
      method: fields ? "POST" : "GET",
      body: fields ? new URLSearchParams(fields) : undefined,
    }),
    params,
    context,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

async function insertCategory(name = "Gear", sortOrder = 0) {
  const [row] = await db
    .insert(classifiedCategories)
    .values({ name, sortOrder })
    .returning({ id: classifiedCategories.id });
  return row.id;
}

describe("admin/classified-categories index", () => {
  it("lists categories in order with ad counts", async () => {
    const gear = await insertCategory("Gear", 1);
    await insertCategory("Lessons", 0);
    await db.insert(classifiedAds).values({
      posterId: await insertTestUser(),
      title: "Guitar",
      description: "Nice",
      categoryId: gear,
    });

    const { categories } = await indexLoader(makeArgs({}));

    expect(categories.map((c) => [c.name, c.adCount])).toEqual([
      ["Lessons", 0],
      ["Gear", 1],
    ]);
  });

  it("creates a category and redirects to its edit page", async () => {
    const response = (await indexAction(
      makeArgs({}, { _action: "createCategory", name: "  Gear " }),
    )) as Response;

    const [row] = await db.select().from(classifiedCategories);
    expect(response.headers.get("Location")).toBe(
      `/admin/classifieds/categories`,
    );
    expect(row).toMatchObject({ name: "Gear", sortOrder: 0 });
  });

  it("returns an error for a blank name", async () => {
    const result = (await indexAction(
      makeArgs({}, { _action: "createCategory", name: "  " }),
    )) as { formState: { errors: string[] } };
    expect(result.formState.errors).toEqual(["Name is required"]);
    expect(await db.select().from(classifiedCategories)).toEqual([]);
  });

  it("returns an error for a duplicate name", async () => {
    await insertCategory("Gear");
    const result = (await indexAction(
      makeArgs({}, { _action: "createCategory", name: "Gear" }),
    )) as { formState: { errors: string[] } };
    expect(result.formState.errors[0]).toContain(
      "already a classified category",
    );
  });

  it("deletes an empty category", async () => {
    const id = await insertCategory();
    const result = await indexAction(
      makeArgs({}, { _action: "deleteCategory", id: String(id) }),
    );
    expect(result).toEqual({ ok: true });
    expect(await db.select().from(classifiedCategories)).toEqual([]);
  });

  it("explains why a category with ads can't be deleted", async () => {
    const id = await insertCategory();
    await db.insert(classifiedAds).values({
      posterId: await insertTestUser(),
      title: "Guitar",
      description: "Nice",
      categoryId: id,
    });
    const result = (await indexAction(
      makeArgs({}, { _action: "deleteCategory", id: String(id) }),
    )) as { error: string };
    expect(result.error).toContain("still has 1 ad");
    expect(await db.select().from(classifiedCategories)).toHaveLength(1);
  });

  it("rejects an unknown action", async () => {
    await expect(
      indexAction(makeArgs({}, { _action: "nope" })),
    ).rejects.toMatchObject({ status: 400 });
  });
});

describe("admin/classified-categories reorder", () => {
  const reorder = (ids: number[]) =>
    makeArgs({}, [
      ["_action", "reorderCategories"],
      ...ids.map((id): [string, string] => ["id", String(id)]),
    ]);

  it("saves the submitted order", async () => {
    const gear = await insertCategory("Gear", 0);
    const lessons = await insertCategory("Lessons", 1);

    expect(await indexAction(reorder([lessons, gear]))).toEqual({ ok: true });

    const { categories } = await indexLoader(makeArgs({}));
    expect(categories.map((c) => c.name)).toEqual(["Lessons", "Gear"]);
  });

  it("reports a list that changed underneath the admin", async () => {
    const gear = await insertCategory("Gear", 0);
    await insertCategory("Lessons", 1);

    const result = await indexAction(reorder([gear]));

    expect(result).toMatchObject({
      reorderError: expect.stringContaining("changed"),
    });
  });

  it("rejects non-numeric ids", async () => {
    await expect(
      indexAction(
        makeArgs({}, [
          ["_action", "reorderCategories"],
          ["id", "abc"],
        ]),
      ),
    ).rejects.toMatchObject({ status: 400 });
  });
});

describe("admin/classified-categories show", () => {
  it("loads the category's values", async () => {
    const id = await insertCategory("Gear", 4);
    const { initialValues } = await showLoader(
      makeArgs({ categoryId: String(id) }),
    );
    expect(initialValues).toEqual({ name: "Gear" });
  });

  it("404s for a missing or non-numeric id", async () => {
    await expect(
      showLoader(makeArgs({ categoryId: "9999" })),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      showLoader(makeArgs({ categoryId: "abc" })),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("updates the name", async () => {
    const id = await insertCategory("Gear", 0);
    const result = await showAction(
      makeArgs(
        { categoryId: String(id) },
        { _action: "updateCategory", name: "Equipment" },
      ),
    );
    expect(result).toEqual({ ok: true });
    const [row] = await db.select().from(classifiedCategories);
    expect(row).toMatchObject({ name: "Equipment", sortOrder: 0 });
  });
});
