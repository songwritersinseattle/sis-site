import { recurrenceColumnsFor } from "~/test/recurrence";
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
import { loader } from "~/routes/series/detail";
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";

// ── module mocks ──────────────────────────────────────────────────────────────

vi.mock("react-router", () => ({
  Link: () => null,
  // auth-context.ts calls this at module load time to mint userContext /
  // sessionContext keys — a plain object is all a test needs it to be.
  createContext: () => ({}),
}));

// ── imports after mocks ───────────────────────────────────────────────────────

import { eq } from "drizzle-orm";
import {
  categoryFields,
  eventSeries,
  eventCategories,
  registrationTiers,
  seriesTierDefaults,
  user,
} from "~/lib/db/schema";
import { userContext } from "~/lib/auth-context";
import { addSeriesHostByEmail } from "~/lib/events/hosts.server";

// ── test database lifecycle ───────────────────────────────────────────────────

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

// ── helpers ───────────────────────────────────────────────────────────────────

type LoaderData = Exclude<Awaited<ReturnType<typeof loader>>, Response>;

function assertLoaderData(
  result: Awaited<ReturnType<typeof loader>>,
): LoaderData {
  if (result instanceof Response)
    throw new Error("Unexpected redirect from loader");
  return result;
}

function makeLoaderArgs(
  slug: string,
  currentUser: { id: string; roles?: string[] } | null = null,
) {
  const context = new Map<unknown, unknown>([
    [readDbContext, db],
    [
      userContext,
      currentUser ? { ...currentUser, roles: currentUser.roles ?? [] } : null,
    ],
  ]);
  return {
    request: new Request(`http://localhost/series/${slug}`),
    params: { slug },
    context,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

async function loadOrThrow(
  slug: string,
  currentUser: { id: string; roles?: string[] } | null = null,
) {
  return assertLoaderData(await loader(makeLoaderArgs(slug, currentUser)));
}

async function insertShowcaseCategory() {
  const [cat] = await db
    .insert(eventCategories)
    .values({ name: "Showcase", slug: "showcase" })
    .onConflictDoUpdate({
      target: eventCategories.slug,
      set: { name: "Showcase" },
    })
    .returning({ id: eventCategories.id });
  return cat.id;
}

async function insertShowcaseSeries(
  slug = "test-venue",
  opts: {
    name?: string;
    rrule?: string | null;
    isPublic?: boolean;
    customFields?: Record<string, string | null>;
  } = {},
) {
  const categoryId = await insertShowcaseCategory();
  const [series] = await db
    .insert(eventSeries)
    .values({
      name: opts.name ?? "Test Venue",
      slug,
      ...recurrenceColumnsFor(opts.rrule ?? "FREQ=MONTHLY;BYDAY=2SA"),
      categoryId,
      isPublic: opts.isPublic ?? true,
      startTime: "19:00:00",
      endTime: "21:00:00",
      customFields: opts.customFields,
    })
    .returning({ id: eventSeries.id });
  return series.id;
}

async function insertPerformerTier(seriesId: number) {
  const series = await db.query.eventSeries.findFirst({
    where: eq(eventSeries.id, seriesId),
  });
  await db
    .insert(registrationTiers)
    .values({
      categoryId: series!.categoryId!,
      name: "Performer",
      slug: "performer",
      requiresApproval: true,
      isPublic: true,
      sortOrder: 0,
    })
    .onConflictDoNothing();
  await db
    .insert(user)
    .values({
      id: "u1",
      name: "Test User",
      email: "test@example.com",
      emailVerified: false,
    })
    .onConflictDoNothing();
}

// ── loader ────────────────────────────────────────────────────────────────────

describe("series/detail loader", () => {
  it("404s for an unknown slug", async () => {
    await expect(loadOrThrow("nonexistent")).rejects.toMatchObject({
      status: 404,
    });
  });

  it("404s for a series with isPublic: false", async () => {
    await insertShowcaseSeries("hidden-venue", { isPublic: false });
    await expect(loadOrThrow("hidden-venue")).rejects.toMatchObject({
      status: 404,
    });
  });

  it("returns the series and its custom fields for a showcase-category series", async () => {
    const seriesId = await insertShowcaseSeries("couth-buzzard", {
      name: "Couth Buzzard",
      customFields: { ageRestriction: "21+" },
    });
    const categoryId = (await db.query.eventSeries.findFirst({
      where: eq(eventSeries.id, seriesId),
    }))!.categoryId!;
    await db.insert(categoryFields).values({
      categoryId,
      slug: "ageRestriction",
      label: "Age restriction",
      fieldType: "text",
      sortOrder: 0,
    });

    const result = await loadOrThrow("couth-buzzard");

    expect(result.series.name).toBe("Couth Buzzard");
    expect(result.seriesCategoryFields).toHaveLength(1);
    expect(result.seriesCategoryFields[0].slug).toBe("ageRestriction");
  });

  it("reports the series' performer-tier default as the page-level capacity", async () => {
    const seriesId = await insertShowcaseSeries("couth-buzzard");
    await insertPerformerTier(seriesId);
    const performerTier = await db.query.registrationTiers.findFirst({
      where: eq(registrationTiers.slug, "performer"),
    });
    await db.insert(seriesTierDefaults).values({
      seriesId,
      tierId: performerTier!.id,
      defaultCapacity: 8,
    });

    const result = await loadOrThrow("couth-buzzard");

    expect(result.performerCapacity).toBe(8);
  });

  it("reports null page-level capacity when the series has no performer default", async () => {
    const seriesId = await insertShowcaseSeries("couth-buzzard");
    await insertPerformerTier(seriesId);

    const result = await loadOrThrow("couth-buzzard");

    expect(result.performerCapacity).toBeNull();
  });

  it("canManage is false for a logged-out visitor", async () => {
    await insertShowcaseSeries("couth-buzzard");

    const result = await loadOrThrow("couth-buzzard");

    expect(result.canManage).toBe(false);
  });

  it("canManage is false for a logged-in user who is neither admin nor series host", async () => {
    await insertShowcaseSeries("couth-buzzard");

    const result = await loadOrThrow("couth-buzzard", { id: "u1", roles: [] });

    expect(result.canManage).toBe(false);
  });

  it("canManage is true for a site admin", async () => {
    await insertShowcaseSeries("couth-buzzard");

    const result = await loadOrThrow("couth-buzzard", {
      id: "admin1",
      roles: ["superadmin"],
    });

    expect(result.canManage).toBe(true);
  });

  it("canManage is true for a series host with no admin roles", async () => {
    const seriesId = await insertShowcaseSeries("couth-buzzard");
    await db
      .insert(user)
      .values({ id: "u1", email: "host@example.com", name: "Series Hosty" })
      .onConflictDoNothing();
    await addSeriesHostByEmail(seriesId, "host@example.com");

    const result = await loadOrThrow("couth-buzzard", { id: "u1", roles: [] });

    expect(result.canManage).toBe(true);
  });
});

describe("online join details (#387)", () => {
  it("never sends a series' join link to the browser", async () => {
    await db.insert(eventSeries).values({
      name: "Support Group",
      slug: "support-group",
      isPublic: true,
      ...recurrenceColumnsFor("FREQ=MONTHLY;BYDAY=2SA"),
      startTime: "19:00:00",
      endTime: "21:00:00",
      onlineUrl: "https://zoom.us/j/series",
      onlineInstructions: "Passcode: 4567",
    });

    const result = assertLoaderData(
      await loader(makeLoaderArgs("support-group")),
    );

    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain("zoom.us");
    expect(serialized).not.toContain("4567");
  });
});
