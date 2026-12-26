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
import { loader, action } from "~/routes/admin/event-categories/show";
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
vi.mock("~/components/Button", () => ({ Button: () => null }));
vi.mock("~/components/ConfirmDialog", () => ({ ConfirmDialog: () => null }));
vi.mock("~/lib/form-contexts", () => ({ useAppForm: () => ({}) }));

// ── imports after mocks ───────────────────────────────────────────────────────

import { eq } from "drizzle-orm";
import {
  categoryFields,
  eventCategories,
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

async function insertCategory(name = "Showcase", slug = "showcase") {
  const [category] = await db
    .insert(eventCategories)
    .values({ name, slug })
    .returning({ id: eventCategories.id });
  return category.id;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makeArgs(categoryId: number, request?: Request): any {
  return {
    context: new Map([[readDbContext, db]]),
    params: { categoryId: String(categoryId) },
    request:
      request ??
      new Request(`http://localhost/admin/events/categories/${categoryId}`),
  };
}

function makePostRequest(
  categoryId: number,
  fields: Record<string, string>,
): Request {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    formData.set(key, value);
  }
  return new Request(`http://localhost/admin/events/categories/${categoryId}`, {
    method: "POST",
    body: formData,
  });
}

// ── loader ────────────────────────────────────────────────────────────────────

describe("event-categories/show loader", () => {
  it("returns the category, its fields, and its tiers", async () => {
    const categoryId = await insertCategory();
    await db
      .insert(categoryFields)
      .values({ categoryId, slug: "artist-name", label: "Artist Name" });
    await db.insert(registrationTiers).values({
      categoryId,
      name: "Performer",
      slug: "performer",
      sortOrder: 0,
    });

    const result = await loader(makeArgs(categoryId));

    expect(result.category.id).toBe(categoryId);
    expect(result.fields).toHaveLength(1);
    expect(result.tiers).toHaveLength(1);
  });

  it("404s for a nonexistent category", async () => {
    await expect(loader(makeArgs(999999))).rejects.toMatchObject({
      status: 404,
    });
  });
});

// ── action: addField ─────────────────────────────────────────────────────────

describe("event-categories/show action — addField", () => {
  it("returns a validation error (not a 500) when label is missing", async () => {
    const categoryId = await insertCategory();

    const result = (await action(
      makeArgs(
        categoryId,
        makePostRequest(categoryId, {
          _action: "addField",
          label: "",
          description: "",
          fieldType: "text",
        }),
      ),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    )) as any;

    expect(result.addFieldFormState).toBeDefined();
    expect(result.addFieldFormState.errors.length).toBeGreaterThan(0);

    const fields = await db
      .select()
      .from(categoryFields)
      .where(eq(categoryFields.categoryId, categoryId));
    expect(fields).toHaveLength(0);
  });

  it("creates a field with a slugified label on success", async () => {
    const categoryId = await insertCategory();

    const result = await action(
      makeArgs(
        categoryId,
        makePostRequest(categoryId, {
          _action: "addField",
          label: "Artist Name!",
          description: "",
          fieldType: "text",
        }),
      ),
    );

    expect(result).toEqual({ ok: true });

    const [field] = await db
      .select()
      .from(categoryFields)
      .where(eq(categoryFields.categoryId, categoryId));
    expect(field).toMatchObject({ label: "Artist Name!", slug: "artist-name" });
  });
});

// ── action: addTier ──────────────────────────────────────────────────────────

describe("event-categories/show action — addTier", () => {
  it("returns a validation error (not a 500) when name is missing", async () => {
    const categoryId = await insertCategory();

    const result = (await action(
      makeArgs(
        categoryId,
        makePostRequest(categoryId, {
          _action: "addTier",
          name: "",
          requiresApproval: "false",
          isPublic: "true",
          showNamesOnCards: "false",
        }),
      ),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    )) as any;

    expect(result.addTierFormState).toBeDefined();
    expect(result.addTierFormState.errors.length).toBeGreaterThan(0);

    const tiers = await db
      .select()
      .from(registrationTiers)
      .where(eq(registrationTiers.categoryId, categoryId));
    expect(tiers).toHaveLength(0);
  });

  it("creates a tier with a slugified name on success", async () => {
    const categoryId = await insertCategory();

    const result = await action(
      makeArgs(
        categoryId,
        makePostRequest(categoryId, {
          _action: "addTier",
          name: "Performer!",
          requiresApproval: "true",
          isPublic: "false",
          showNamesOnCards: "true",
        }),
      ),
    );

    expect(result).toEqual({ ok: true });

    const [tier] = await db
      .select()
      .from(registrationTiers)
      .where(eq(registrationTiers.categoryId, categoryId));
    expect(tier).toMatchObject({
      name: "Performer!",
      slug: "performer",
      requiresApproval: true,
      isPublic: false,
      showNamesOnCards: true,
    });
  });
});

// ── action: updateTiers ───────────────────────────────────────────────────────

describe("event-categories/show action — updateTiers", () => {
  it("updates requiresApproval and isPublic for every tier in one submission", async () => {
    const categoryId = await insertCategory();
    const [performer] = await db
      .insert(registrationTiers)
      .values({
        categoryId,
        name: "Performer",
        slug: "performer",
        sortOrder: 0,
        requiresApproval: false,
        isPublic: true,
      })
      .returning();
    const [attendee] = await db
      .insert(registrationTiers)
      .values({
        categoryId,
        name: "Attendee",
        slug: "attendee",
        sortOrder: 1,
        requiresApproval: false,
        isPublic: true,
      })
      .returning();

    const result = await action(
      makeArgs(
        categoryId,
        makePostRequest(categoryId, {
          _action: "updateTiers",
          [`requiresApproval_${performer.id}`]: "true",
          [`isPublic_${performer.id}`]: "false",
          [`showNamesOnCards_${performer.id}`]: "true",
        }),
      ),
    );

    expect(result).toEqual({ ok: true });

    const updatedPerformer = await db.query.registrationTiers.findFirst({
      where: eq(registrationTiers.id, performer.id),
    });
    expect(updatedPerformer).toMatchObject({
      requiresApproval: true,
      isPublic: false,
      showNamesOnCards: true,
    });

    // Untouched fields for a tier not present in the submission stay as-is.
    const updatedAttendee = await db.query.registrationTiers.findFirst({
      where: eq(registrationTiers.id, attendee.id),
    });
    expect(updatedAttendee).toMatchObject({
      requiresApproval: false,
      isPublic: true,
    });
  });

  it("ignores a tierId belonging to a different category", async () => {
    const categoryId = await insertCategory();
    const otherCategoryId = await insertCategory("Workshop", "workshop");
    const [otherTier] = await db
      .insert(registrationTiers)
      .values({
        categoryId: otherCategoryId,
        name: "Attendee",
        slug: "attendee",
        sortOrder: 1,
        requiresApproval: false,
      })
      .returning();

    const result = await action(
      makeArgs(
        categoryId,
        makePostRequest(categoryId, {
          _action: "updateTiers",
          [`requiresApproval_${otherTier.id}`]: "true",
        }),
      ),
    );

    expect(result).toEqual({ ok: true });
    const unchanged = await db.query.registrationTiers.findFirst({
      where: eq(registrationTiers.id, otherTier.id),
    });
    expect(unchanged).toMatchObject({ requiresApproval: false });
  });
});

// ── action: deleteField / deleteTier ─────────────────────────────────────────

describe("event-categories/show action — delete", () => {
  it("deletes a field", async () => {
    const categoryId = await insertCategory();
    const [field] = await db
      .insert(categoryFields)
      .values({ categoryId, slug: "artist-name", label: "Artist Name" })
      .returning();

    const result = await action(
      makeArgs(
        categoryId,
        makePostRequest(categoryId, {
          _action: "deleteField",
          id: String(field.id),
        }),
      ),
    );

    expect(result).toEqual({ ok: true });
    const fields = await db
      .select()
      .from(categoryFields)
      .where(eq(categoryFields.categoryId, categoryId));
    expect(fields).toHaveLength(0);
  });

  it("deletes a tier", async () => {
    const categoryId = await insertCategory();
    const [tier] = await db
      .insert(registrationTiers)
      .values({
        categoryId,
        name: "Performer",
        slug: "performer",
        sortOrder: 0,
      })
      .returning();

    const result = await action(
      makeArgs(
        categoryId,
        makePostRequest(categoryId, {
          _action: "deleteTier",
          id: String(tier.id),
        }),
      ),
    );

    expect(result).toEqual({ ok: true });
    const tiers = await db
      .select()
      .from(registrationTiers)
      .where(eq(registrationTiers.categoryId, categoryId));
    expect(tiers).toHaveLength(0);
  });
});

// ── action: updateCategory ───────────────────────────────────────────────────

describe("event-categories/show action — updateCategory", () => {
  it("returns a validation error when name is missing", async () => {
    const categoryId = await insertCategory();

    const result = (await action(
      makeArgs(
        categoryId,
        makePostRequest(categoryId, {
          _action: "updateCategory",
          name: "",
          description: "",
          color: "",
        }),
      ),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    )) as any;

    expect(result.updateCategoryFormState).toBeDefined();
    expect(result.updateCategoryFormState.errors.length).toBeGreaterThan(0);
  });

  it("updates the category on success", async () => {
    const categoryId = await insertCategory();

    const result = await action(
      makeArgs(
        categoryId,
        makePostRequest(categoryId, {
          _action: "updateCategory",
          name: "Renamed",
          description: "A description",
          color: "#ff0000",
        }),
      ),
    );

    expect(result).toEqual({ ok: true });
    const updated = await db.query.eventCategories.findFirst({
      where: eq(eventCategories.id, categoryId),
    });
    expect(updated).toMatchObject({
      name: "Renamed",
      description: "A description",
      color: "#ff0000",
    });
  });
});
