import {
  vi,
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { readDbContext } from "~/lib/db-context";
import type { FetcherSubmitFunction } from "react-router";
import { loader, action } from "~/routes/admin/event-categories/tier";
import {
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  stubDbTransactions,
  db,
} from "~/test/db";

// ── module mocks ──────────────────────────────────────────────────────────────

vi.mock("react-router", () => ({
  createContext: () => ({}),
  Link: () => null,
  useFetcher: () => ({
    submit: vi.fn<FetcherSubmitFunction>(),
    state: "idle",
    data: undefined,
  }),
}));

vi.mock("~/components/Box", () => ({ Box: () => null }));
vi.mock("~/lib/form-contexts", () => ({ useAppForm: () => ({}) }));

// ── imports after mocks ───────────────────────────────────────────────────────

import { eq } from "drizzle-orm";
import {
  eventCategories,
  registrationTierFields,
  registrationTiers,
} from "~/lib/db/schema";

// ── test database lifecycle ───────────────────────────────────────────────────

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

// ── helpers ───────────────────────────────────────────────────────────────────

async function insertTier(name = "Performer", slug = "performer") {
  const [category] = await db
    .insert(eventCategories)
    .values({ name: "Showcase", slug: "showcase" })
    .returning({ id: eventCategories.id });
  const [tier] = await db
    .insert(registrationTiers)
    .values({ categoryId: category.id, name, slug, requiresApproval: true })
    .returning({ id: registrationTiers.id });
  return { categoryId: category.id, tierId: tier.id };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makeArgs(categoryId: number, tierId: number, request?: Request): any {
  return {
    context: new Map([[readDbContext, db]]),
    params: { categoryId: String(categoryId), tierId: String(tierId) },
    request:
      request ??
      new Request(
        `http://localhost/admin/events/categories/${categoryId}/tiers/${tierId}`,
      ),
  };
}

function makePostRequest(
  categoryId: number,
  tierId: number,
  fields: Record<string, string>,
): Request {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    formData.set(key, value);
  }
  return new Request(
    `http://localhost/admin/events/categories/${categoryId}/tiers/${tierId}`,
    { method: "POST", body: formData },
  );
}

// ── loader ────────────────────────────────────────────────────────────────────

describe("event-categories/tier loader", () => {
  it("returns the tier, its category and its fields, ordered by sortOrder", async () => {
    const { categoryId, tierId } = await insertTier();
    await db.insert(registrationTierFields).values([
      {
        tierId,
        slug: "email",
        label: "Email",
        role: "email",
        sortOrder: 1,
      },
      {
        tierId,
        slug: "artistName",
        label: "Artist Name",
        role: "name",
        sortOrder: 0,
      },
    ]);

    const result = await loader(makeArgs(categoryId, tierId));

    expect(result.tier.id).toBe(tierId);
    // The breadcrumb trail names the category the tier sits in.
    expect(result.category).toMatchObject({ id: categoryId, name: "Showcase" });
    expect(result.fields.map((f) => f.slug)).toEqual(["artistName", "email"]);
  });

  it("404s for a tier that doesn't exist", async () => {
    const { categoryId } = await insertTier();
    await expect(loader(makeArgs(categoryId, 999999))).rejects.toMatchObject({
      status: 404,
    });
  });

  it("404s when the tier belongs to a different category", async () => {
    const { tierId } = await insertTier();
    const [otherCategory] = await db
      .insert(eventCategories)
      .values({ name: "Other", slug: "other" })
      .returning({ id: eventCategories.id });

    await expect(
      loader(makeArgs(otherCategory.id, tierId)),
    ).rejects.toMatchObject({ status: 404 });
  });
});

// ── action: addField ─────────────────────────────────────────────────────────

describe("event-categories/tier action — addField", () => {
  it("returns a validation error (not a 500) when label is missing", async () => {
    const { categoryId, tierId } = await insertTier();

    const result = (await action(
      makeArgs(
        categoryId,
        tierId,
        makePostRequest(categoryId, tierId, {
          _action: "addField",
          label: "",
          description: "",
          fieldType: "text",
          role: "",
          required: "true",
        }),
      ),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    )) as any;

    expect(result.addFieldFormState).toBeDefined();
    expect(result.addFieldFormState.errors.length).toBeGreaterThan(0);

    const fields = await db
      .select()
      .from(registrationTierFields)
      .where(eq(registrationTierFields.tierId, tierId));
    expect(fields).toHaveLength(0);
  });

  it("creates a field with a slugified label, role, and required flag", async () => {
    const { categoryId, tierId } = await insertTier();

    const result = await action(
      makeArgs(
        categoryId,
        tierId,
        makePostRequest(categoryId, tierId, {
          _action: "addField",
          label: "Artist Name!",
          description: "Your stage name",
          fieldType: "text",
          role: "name",
          required: "true",
        }),
      ),
    );

    expect(result).toEqual({ ok: true });

    const [field] = await db
      .select()
      .from(registrationTierFields)
      .where(eq(registrationTierFields.tierId, tierId));
    expect(field).toMatchObject({
      label: "Artist Name!",
      slug: "artist-name",
      description: "Your stage name",
      fieldType: "text",
      role: "name",
      required: true,
    });
  });

  it("stores a null role and optional required flag when left unset", async () => {
    const { categoryId, tierId } = await insertTier();

    const result = await action(
      makeArgs(
        categoryId,
        tierId,
        makePostRequest(categoryId, tierId, {
          _action: "addField",
          label: "Anything else?",
          description: "",
          fieldType: "textarea",
          role: "",
          required: "false",
        }),
      ),
    );

    expect(result).toEqual({ ok: true });

    const [field] = await db
      .select()
      .from(registrationTierFields)
      .where(eq(registrationTierFields.tierId, tierId));
    expect(field).toMatchObject({
      role: null,
      required: false,
      fieldType: "textarea",
    });
  });

  it("increments sortOrder after existing fields", async () => {
    const { categoryId, tierId } = await insertTier();
    await db
      .insert(registrationTierFields)
      .values({ tierId, slug: "email", label: "Email", sortOrder: 3 });

    await action(
      makeArgs(
        categoryId,
        tierId,
        makePostRequest(categoryId, tierId, {
          _action: "addField",
          label: "Second Field",
          description: "",
          fieldType: "text",
          role: "",
          required: "true",
        }),
      ),
    );

    const [newField] = await db
      .select()
      .from(registrationTierFields)
      .where(eq(registrationTierFields.slug, "second-field"));
    expect(newField.sortOrder).toBe(4);
  });
});

// ── action: deleteField ──────────────────────────────────────────────────────

describe("event-categories/tier action — deleteField", () => {
  it("deletes a field", async () => {
    const { categoryId, tierId } = await insertTier();
    const [field] = await db
      .insert(registrationTierFields)
      .values({ tierId, slug: "artist-name", label: "Artist Name" })
      .returning();

    const result = await action(
      makeArgs(
        categoryId,
        tierId,
        makePostRequest(categoryId, tierId, {
          _action: "deleteField",
          id: String(field.id),
        }),
      ),
    );

    expect(result).toEqual({ ok: true });
    const fields = await db
      .select()
      .from(registrationTierFields)
      .where(eq(registrationTierFields.tierId, tierId));
    expect(fields).toHaveLength(0);
  });
});
