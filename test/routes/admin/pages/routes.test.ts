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
  action as indexAction,
  loader as indexLoader,
} from "~/routes/admin/pages/index";
import { action as newAction } from "~/routes/admin/pages/new";
import {
  action as showAction,
  loader as showLoader,
} from "~/routes/admin/pages/show";
import { userContext } from "~/lib/auth-context";
import { readDbContext } from "~/lib/db-context";
import { contentRevisions, navigationItems, pages } from "~/lib/db/schema";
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

/**
 * Loader and action args for a signed-in user. Only the roles differ between
 * the two: `getAbility` builds the ability from them, as it does per request.
 */
async function makeArgs(
  params: Record<string, string>,
  fields?: Record<string, string>,
  who: Who = "superadmin",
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
    request: new Request("http://localhost/admin/cms/pages", {
      method: fields ? "POST" : "GET",
      body: fields ? new URLSearchParams(fields) : undefined,
    }),
    params,
    context,
    userId: id,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

const createFields = {
  _action: "createPage",
  title: "About us",
  slug: "about",
  body: "We **sing**.",
  published: "true",
  showTableOfContents: "false",
};

async function insertPage(values: Partial<typeof pages.$inferInsert> = {}) {
  const [row] = await db
    .insert(pages)
    .values({ slug: "about", title: "About us", body: "We sing.", ...values })
    .returning({ id: pages.id });
  return row.id;
}

type FormErrorResult = { formState: { errors: string[] } };

describe("admin/pages index", () => {
  it("lists the pages", async () => {
    await insertPage({ slug: "b", title: "Beta", published: false });
    await insertPage({ slug: "a", title: "Alpha" });

    const { pages: rows } = await indexLoader(await makeArgs({}));

    expect(rows.map((p) => [p.title, p.slug, p.published])).toEqual([
      ["Alpha", "a", true],
      ["Beta", "b", false],
    ]);
  });

  it("deletes a page", async () => {
    const id = await insertPage();

    const result = await indexAction(
      await makeArgs({}, { _action: "deletePage", id: String(id) }),
    );

    expect(result).toEqual({ ok: true });
    expect(await db.select().from(pages)).toEqual([]);
  });

  it("won't delete a page the menu links to, and says why", async () => {
    const id = await insertPage();
    await db
      .insert(navigationItems)
      .values({ kind: "link", position: 0, pageId: id });

    const result = (await indexAction(
      await makeArgs({}, { _action: "deletePage", id: String(id) }),
    )) as { error: string };

    expect(result.error).toBe(
      '"About us" is in the site menu (1 entry). Remove it from the menu before deleting it.',
    );
    expect(await db.select().from(pages)).toHaveLength(1);
  });

  it("refuses a member, who must not delete anything", async () => {
    const id = await insertPage();

    await expect(
      indexAction(
        await makeArgs({}, { _action: "deletePage", id: String(id) }, "member"),
      ),
    ).rejects.toMatchObject({ status: 403 });
    expect(await db.select().from(pages)).toHaveLength(1);
  });

  it("404s for a missing page and 400s for a bad id or action", async () => {
    await expect(
      indexAction(await makeArgs({}, { _action: "deletePage", id: "9999" })),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      indexAction(await makeArgs({}, { _action: "deletePage", id: "x" })),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      indexAction(await makeArgs({}, { _action: "nope" })),
    ).rejects.toMatchObject({ status: 400 });
  });
});

describe("admin/pages new", () => {
  it("creates a page with its first revision and goes to its edit page", async () => {
    const args = await makeArgs({}, createFields);

    const response = (await newAction(args)) as Response;

    const [row] = await db.select().from(pages);
    expect(response.headers.get("Location")).toBe(`/admin/cms/pages/${row.id}`);
    expect(row).toMatchObject({
      slug: "about",
      title: "About us",
      body: "We **sing**.",
      published: true,
      showTableOfContents: false,
    });
    const revisions = await db.select().from(contentRevisions);
    expect(revisions).toMatchObject([
      { recordType: "page", recordId: row.id, authorUserId: args.userId },
    ]);
  });

  it("makes the slug from the title when it is left blank", async () => {
    await newAction(
      await makeArgs(
        {},
        { ...createFields, slug: "", title: "Open Mic Night!" },
      ),
    );
    expect((await db.select().from(pages))[0].slug).toBe("open-mic-night");
  });

  it("stores an unchecked box as false, so a draft stays a draft", async () => {
    await newAction(
      await makeArgs({}, { ...createFields, published: "false" }),
    );
    expect((await db.select().from(pages))[0].published).toBe(false);
  });

  it.each([
    ["a blank title", { title: "  " }, "Title is required"],
    [
      "a slug with spaces",
      { slug: "two words" },
      "Slug can only have lowercase letters, numbers, hyphens and underscores, like about-us",
    ],
    [
      "a slug the site already serves",
      { slug: "events" },
      "/events is already used by the site, so a page there could never be reached. Choose another slug.",
    ],
  ])("refuses %s, and creates nothing", async (_name, override, message) => {
    const result = (await newAction(
      await makeArgs({}, { ...createFields, ...override }),
    )) as FormErrorResult;

    expect(result.formState.errors).toEqual([message]);
    expect(await db.select().from(pages)).toEqual([]);
  });

  it("refuses a slug another page has, without a second page or revision", async () => {
    await insertPage({ slug: "about" });

    const result = (await newAction(
      await makeArgs({}, createFields),
    )) as FormErrorResult;

    expect(result.formState.errors).toEqual([
      "A page at /about already exists.",
    ]);
    expect(await db.select().from(pages)).toHaveLength(1);
    expect(await db.select().from(contentRevisions)).toEqual([]);
  });

  it("refuses a member", async () => {
    await expect(
      newAction(await makeArgs({}, createFields, "member")),
    ).rejects.toMatchObject({ status: 403 });
    expect(await db.select().from(pages)).toEqual([]);
  });

  it("400s for an unknown action", async () => {
    await expect(
      newAction(await makeArgs({}, { ...createFields, _action: "nope" })),
    ).rejects.toMatchObject({ status: 400 });
  });
});

describe("admin/pages show", () => {
  it("404s for a missing or non-numeric page", async () => {
    await expect(
      showLoader(await makeArgs({ pageId: "999999" })),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      showLoader(await makeArgs({ pageId: "abc" })),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("loads the page, who links to it, and a preview", async () => {
    const id = await insertPage({ body: "## Hello\n\nWe **sing**." });
    await insertPage({
      slug: "other",
      title: "Other",
      body: "See [us](/about).",
    });

    const data = await showLoader(await makeArgs({ pageId: String(id) }));

    expect(data.initialValues).toMatchObject({
      slug: "about",
      title: "About us",
      published: true,
    });
    expect(data.linkers.pages.map((p) => p.title)).toEqual(["Other"]);
    expect(data.preview.html).toContain("<strong>sing</strong>");
    expect(data.addressIsReserved).toBe(false);
  });

  it("previews a draft, which the public page won't show", async () => {
    const id = await insertPage({ published: false, body: "Secret." });

    const data = await showLoader(await makeArgs({ pageId: String(id) }));

    expect(data.preview.html).toContain("Secret.");
    expect(data.initialValues.published).toBe(false);
  });

  it("opens a plain body in rich text and one it would damage in source", async () => {
    const plain = await insertPage({ body: "Some **plain** words." });
    // Strikethrough renders on the site, but the editor doesn't know it.
    const struck = await insertPage({
      slug: "struck",
      title: "Struck",
      body: "Some ~~struck~~ words.",
    });

    expect(
      (await showLoader(await makeArgs({ pageId: String(plain) }))).editorMode,
    ).toBe("wysiwyg");
    expect(
      (await showLoader(await makeArgs({ pageId: String(struck) }))).editorMode,
    ).toBe("source");
  });

  it("flags a page whose address the site itself uses", async () => {
    const id = await insertPage({ slug: "events", title: "Events" });

    const data = await showLoader(await makeArgs({ pageId: String(id) }));

    expect(data.addressIsReserved).toBe(true);
  });

  it("refuses a member, for the loader and the action", async () => {
    const id = await insertPage();
    const fields = { ...createFields, _action: "updatePage" };

    await expect(
      showLoader(await makeArgs({ pageId: String(id) }, undefined, "member")),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      showAction(await makeArgs({ pageId: String(id) }, fields, "member")),
    ).rejects.toMatchObject({ status: 403 });
  });

  describe("update", () => {
    const fields = {
      ...createFields,
      _action: "updatePage",
      body: "Now with **more**.",
    };

    it("saves, and revises the history because the body changed", async () => {
      const id = await insertPage();
      const args = await makeArgs({ pageId: String(id) }, fields);

      expect(await showAction(args)).toEqual({ ok: true });

      expect((await db.select().from(pages))[0].body).toBe(
        "Now with **more**.",
      );
      const revisions = await db
        .select()
        .from(contentRevisions)
        .where(eq(contentRevisions.recordId, id));
      expect(revisions).toMatchObject([
        { body: "Now with **more**.", authorUserId: args.userId },
      ]);
    });

    it("can move a page to a new slug", async () => {
      const id = await insertPage();

      await showAction(
        await makeArgs({ pageId: String(id) }, { ...fields, slug: "about-us" }),
      );

      expect((await db.select().from(pages))[0].slug).toBe("about-us");
    });

    it("requires a slug instead of making one up and moving the page", async () => {
      const id = await insertPage();

      const result = (await showAction(
        await makeArgs({ pageId: String(id) }, { ...fields, slug: "" }),
      )) as FormErrorResult;

      expect(result.formState.errors).toEqual(["Slug is required"]);
      expect((await db.select().from(pages))[0].slug).toBe("about");
    });

    it("refuses a move onto a reserved or a taken slug", async () => {
      await insertPage({ slug: "taken", title: "Taken" });
      const id = await insertPage();

      const reserved = (await showAction(
        await makeArgs({ pageId: String(id) }, { ...fields, slug: "admin" }),
      )) as FormErrorResult;
      const taken = (await showAction(
        await makeArgs({ pageId: String(id) }, { ...fields, slug: "taken" }),
      )) as FormErrorResult;

      expect(reserved.formState.errors[0]).toMatch(/^\/admin is already used/);
      expect(taken.formState.errors).toEqual([
        "A page at /taken already exists.",
      ]);
      expect(
        (await db.select().from(pages).where(eq(pages.id, id)))[0].slug,
      ).toBe("about");
    });

    it("still edits a page that already sits on a reserved slug, if the slug stays", async () => {
      const id = await insertPage({ slug: "events", title: "Events" });

      const result = await showAction(
        await makeArgs(
          { pageId: String(id) },
          { ...fields, slug: "events", title: "Events, edited" },
        ),
      );

      expect(result).toEqual({ ok: true });
      expect((await db.select().from(pages))[0].title).toBe("Events, edited");
    });

    it("400s for an unknown action", async () => {
      const id = await insertPage();
      await expect(
        showAction(
          await makeArgs(
            { pageId: String(id) },
            { ...fields, _action: "nope" },
          ),
        ),
      ).rejects.toMatchObject({ status: 400 });
    });
  });
});
