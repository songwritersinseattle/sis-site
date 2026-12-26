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
} from "~/routes/admin/banners/index";
import {
  action as showAction,
  loader as showLoader,
} from "~/routes/admin/banners/show";
import { readDbContext } from "~/lib/db-context";
import { dismissBanner } from "~/lib/banners.server";
import { banners } from "~/lib/db/schema";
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
// The migration seeds the two original home page banners; start from an
// empty table (rolled back with the test's savepoint).
beforeEach(async () => {
  await db.delete(banners);
});
afterEach(rollbackDb);

function makeArgs(
  params: Record<string, string>,
  fields?: Record<string, string>,
) {
  const context = new Map();
  context.set(readDbContext, db);
  return {
    request: new Request("http://localhost/admin/cms/banners", {
      method: fields ? "POST" : "GET",
      body: fields ? new URLSearchParams(fields) : undefined,
    }),
    params,
    context,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

const validFields = {
  _action: "createBanner",
  title: "Open mic moved",
  body: "Now at **8pm**.",
  variant: "warning",
  audience: "everyone",
  dismissible: "true",
  active: "true",
  startsAt: "",
  endsAt: "",
  sortOrder: "",
};

async function insertBanner(values: Partial<typeof banners.$inferInsert> = {}) {
  const [row] = await db
    .insert(banners)
    .values({ body: "Hello", ...values })
    .returning({ id: banners.id });
  return row.id;
}

describe("admin/banners index", () => {
  it("lists banners with status and dismissal counts", async () => {
    const userId = await insertTestUser();
    const dismissed = await insertBanner({ title: "Dismissed", sortOrder: 0 });
    await insertBanner({ title: "Off", active: false, sortOrder: 1 });
    await dismissBanner(userId, dismissed, db);

    const { banners: rows } = await indexLoader(makeArgs({}));

    expect(rows.map((b) => [b.title, b.status, b.dismissalCount])).toEqual([
      ["Dismissed", "active", 1],
      ["Off", "inactive", 0],
    ]);
  });

  it("creates a banner and redirects to its edit page", async () => {
    const response = (await indexAction(makeArgs({}, validFields))) as Response;

    const [row] = await db.select().from(banners);
    expect(response.headers.get("Location")).toBe(
      `/admin/cms/banners/${row.id}`,
    );
    expect(row).toMatchObject({
      title: "Open mic moved",
      body: "Now at **8pm**.",
      variant: "warning",
      audience: "everyone",
      dismissible: true,
      active: true,
      sortOrder: 0,
    });
  });

  it("stores unchecked checkboxes as false", async () => {
    await indexAction(
      makeArgs({}, { ...validFields, dismissible: "false", active: "false" }),
    );
    const [row] = await db.select().from(banners);
    expect(row).toMatchObject({ dismissible: false, active: false });
  });

  it("returns an error, and creates nothing, for an empty body", async () => {
    const result = (await indexAction(
      makeArgs({}, { ...validFields, body: "  " }),
    )) as { formState: { errors: string[] } };

    expect(result.formState.errors).toEqual(["Body is required"]);
    expect(await db.select().from(banners)).toEqual([]);
  });

  it("deletes a banner", async () => {
    const id = await insertBanner();
    await indexAction(
      makeArgs({}, { _action: "deleteBanner", id: String(id) }),
    );
    expect(await db.select().from(banners)).toEqual([]);
  });

  it("rejects an unknown action", async () => {
    await expect(
      indexAction(makeArgs({}, { _action: "nope" })),
    ).rejects.toMatchObject({ status: 400 });
  });
});

describe("admin/banners show", () => {
  it("404s for a missing or non-numeric banner", async () => {
    await expect(
      showLoader(makeArgs({ bannerId: "999999" })),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      showLoader(makeArgs({ bannerId: "abc" })),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("loads the schedule as Pacific datetime-local values", async () => {
    const id = await insertBanner({
      startsAt: new Date("2026-07-01T16:00:00Z"),
      endsAt: new Date("2026-12-01T17:00:00Z"),
    });

    const { initialValues } = await showLoader(
      makeArgs({ bannerId: String(id) }),
    );

    expect(initialValues.startsAt).toBe("2026-07-01T09:00");
    expect(initialValues.endsAt).toBe("2026-12-01T09:00");
  });

  it("updates a banner, including its schedule", async () => {
    const id = await insertBanner();

    const result = await showAction(
      makeArgs(
        { bannerId: String(id) },
        {
          ...validFields,
          _action: "updateBanner",
          startsAt: "2026-07-01T09:00",
          sortOrder: "7",
        },
      ),
    );

    expect(result).toEqual({ ok: true });
    const [row] = await db.select().from(banners);
    expect(row).toMatchObject({
      title: "Open mic moved",
      sortOrder: 7,
      startsAt: new Date("2026-07-01T16:00:00Z"),
    });
  });

  it("requires a sort order on edit instead of silently keeping the old one", async () => {
    const id = await insertBanner({ body: "Original", sortOrder: 4 });

    const result = (await showAction(
      makeArgs(
        { bannerId: String(id) },
        {
          ...validFields,
          _action: "updateBanner",
          body: "Changed",
          sortOrder: "",
        },
      ),
    )) as { formState: { errors: string[] } };

    expect(result.formState.errors).toEqual(["Sort order is required"]);
    // errorMap.onServer is what keeps the message visible once the form
    // re-derives its errors.
    expect(result.formState).toMatchObject({
      errorMap: { onServer: "Sort order is required" },
    });
    const [row] = await db.select().from(banners);
    expect(row).toMatchObject({ body: "Original", sortOrder: 4 });
  });

  it("returns a validation error instead of saving", async () => {
    const id = await insertBanner({ body: "Original" });

    const result = (await showAction(
      makeArgs(
        { bannerId: String(id) },
        {
          ...validFields,
          _action: "updateBanner",
          startsAt: "2026-07-02T09:00",
          endsAt: "2026-07-01T09:00",
        },
      ),
    )) as { formState: { errors: string[] } };

    expect(result.formState.errors).toEqual([
      "End time must be after the start time",
    ]);
    const [row] = await db.select().from(banners);
    expect(row.body).toBe("Original");
  });
});
