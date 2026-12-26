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
import { action, loader } from "~/routes/admin/series/edit";
import { userContext } from "~/lib/auth-context";
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";

// ── module mocks ──────────────────────────────────────────────────────────────

vi.mock("react-router", () => ({
  createContext: () => ({}),
  redirect: (url: string) =>
    new Response(null, { status: 302, headers: { Location: url } }),
  Link: () => null,
  useFetcher: () => ({ Form: () => null, state: "idle", data: undefined }),
}));

vi.mock("~/components/Button", () => ({ Button: () => null }));

vi.mock("~/lib/auth-context", () => ({
  userContext: { _key: "user" },
  abilityContext: { _key: "ability" },
}));

// ── imports after mocks ───────────────────────────────────────────────────────

import {
  capabilityGrants,
  eventCategories,
  eventSeries,
  registrationTiers,
  seriesScheduleHistory,
  seriesTierDefaults,
  user,
} from "~/lib/db/schema";
import { and, eq } from "drizzle-orm";
import { addSeriesHostByEmail, isSeriesHost } from "~/lib/events/hosts.server";

// ── test database lifecycle ───────────────────────────────────────────────────

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

// ── helpers ───────────────────────────────────────────────────────────────────

// Defaults to a site admin so existing tests (written before this route did
// its own canManageSeries check) keep exercising the unrestricted path;
// series-host-specific tests pass roles: [] explicitly.
function makeContext(
  userId: string | null = "u1",
  roles: string[] = ["superadmin"],
) {
  const store = new Map<unknown, unknown>([
    [readDbContext, db],
    [userContext, userId ? { id: userId, roles } : null],
  ]);
  return {
    get: (key: unknown) => store.get(key as never),
    set: (key: unknown, value: unknown) => store.set(key, value),
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makeArgs(opts: {
  seriesId: number;
  userId?: string | null;
  roles?: string[];
  request?: Request;
}): any {
  return {
    context: makeContext(
      opts.userId === undefined ? "u1" : opts.userId,
      opts.roles,
    ),
    params: { seriesId: String(opts.seriesId) },
    request: opts.request ?? new Request("http://localhost/"),
  };
}

function makePostRequest(fields: Record<string, string>): Request {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    formData.set(key, value);
  }
  return new Request("http://localhost/admin/events/series/1/edit", {
    method: "POST",
    body: formData,
  });
}

async function insertSeries(name = "Test Series") {
  const [series] = await db
    .insert(eventSeries)
    .values({ name, startTime: "19:00:00", endTime: "21:00:00" })
    .returning({ id: eventSeries.id });
  return series.id;
}

async function insertSeriesWithTier() {
  const [category] = await db
    .insert(eventCategories)
    .values({ name: "Showcase", slug: "showcase" })
    .returning({ id: eventCategories.id });
  const [tier] = await db
    .insert(registrationTiers)
    .values({
      categoryId: category.id,
      name: "Attendee",
      slug: "attendee",
      sortOrder: 1,
    })
    .returning({ id: registrationTiers.id });
  const [otherTier] = await db
    .insert(registrationTiers)
    .values({
      categoryId: category.id,
      name: "Performer",
      slug: "performer",
      sortOrder: 0,
      requiresApproval: true,
    })
    .returning({ id: registrationTiers.id });
  const seriesId = await insertSeries();
  await db
    .update(eventSeries)
    .set({ categoryId: category.id })
    .where(eq(eventSeries.id, seriesId));
  return { seriesId, tierId: tier.id, otherTierId: otherTier.id };
}

// ── action: updateSeries ──────────────────────────────────────────────────────

describe("showcase-edit action — updateSeries", () => {
  it("updates the series name and slug and returns { ok: true }", async () => {
    const seriesId = await insertSeries("Old Name");

    const result = await action(
      makeArgs({
        seriesId,
        request: makePostRequest({
          _action: "updateSeries",
          name: "New Name",
          slug: "new-name",
          location: "null",
          setLength: "",
          equipment: "",
          soundCheckInfo: "",
          performerExpectations: "",
          otherInfo: "",
        }),
      }),
    );

    expect(result).toEqual({ ok: true });

    const updated = await db.query.eventSeries.findFirst({
      where: eq(eventSeries.id, seriesId),
    });
    expect(updated?.name).toBe("New Name");
    expect(updated?.slug).toBe("new-name");
  });

  it("returns a form error when slug is missing", async () => {
    const seriesId = await insertSeries("Old Name");

    const result = (await action(
      makeArgs({
        seriesId,
        request: makePostRequest({
          _action: "updateSeries",
          name: "New Name",
          location: "null",
          setLength: "",
          equipment: "",
          soundCheckInfo: "",
          performerExpectations: "",
          otherInfo: "",
        }),
      }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    )) as any;

    expect(result.formState.errors).toContain("Slug is required");
  });

  it("returns a form error for an invalid slug format", async () => {
    const seriesId = await insertSeries("Old Name");

    const result = (await action(
      makeArgs({
        seriesId,
        request: makePostRequest({
          _action: "updateSeries",
          name: "New Name",
          slug: "Not A Valid Slug!",
          location: "null",
          setLength: "",
          equipment: "",
          soundCheckInfo: "",
          performerExpectations: "",
          otherInfo: "",
        }),
      }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    )) as any;

    expect(result.formState.errors[0]).toMatch(/lowercase letters/i);
  });

  it("returns a form error when the slug is already used by another series", async () => {
    await insertSeries("Other Series");
    await db
      .update(eventSeries)
      .set({ slug: "other-series" })
      .where(eq(eventSeries.name, "Other Series"));
    const seriesId = await insertSeries("Old Name");

    const result = (await action(
      makeArgs({
        seriesId,
        request: makePostRequest({
          _action: "updateSeries",
          name: "New Name",
          slug: "other-series",
          location: "null",
          setLength: "",
          equipment: "",
          soundCheckInfo: "",
          performerExpectations: "",
          otherInfo: "",
        }),
      }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    )) as any;

    expect(result.formState.errors[0]).toMatch(/already used/i);

    const updated = await db.query.eventSeries.findFirst({
      where: eq(eventSeries.id, seriesId),
    });
    expect(updated?.name).toBe("Old Name");
  });

  it("saves isPublic: false as a real boolean", async () => {
    const seriesId = await insertSeries("Old Name");

    const result = await action(
      makeArgs({
        seriesId,
        request: makePostRequest({
          _action: "updateSeries",
          name: "Old Name",
          slug: "old-name",
          isPublic: "false",
          location: "null",
          setLength: "",
          equipment: "",
          soundCheckInfo: "",
          performerExpectations: "",
          otherInfo: "",
        }),
      }),
    );

    expect(result).toEqual({ ok: true });

    const updated = await db.query.eventSeries.findFirst({
      where: eq(eventSeries.id, seriesId),
    });
    expect(updated?.isPublic).toBe(false);
  });

  it("defaults isPublic to true when the field is omitted", async () => {
    const seriesId = await insertSeries("Old Name");

    await action(
      makeArgs({
        seriesId,
        request: makePostRequest({
          _action: "updateSeries",
          name: "Old Name",
          slug: "old-name",
          location: "null",
          setLength: "",
          equipment: "",
          soundCheckInfo: "",
          performerExpectations: "",
          otherInfo: "",
        }),
      }),
    );

    const updated = await db.query.eventSeries.findFirst({
      where: eq(eventSeries.id, seriesId),
    });
    expect(updated?.isPublic).toBe(true);
  });

  it("saves isActive: false as a real boolean", async () => {
    const seriesId = await insertSeries("Old Name");

    const result = await action(
      makeArgs({
        seriesId,
        request: makePostRequest({
          _action: "updateSeries",
          name: "Old Name",
          slug: "old-name",
          isActive: "false",
          location: "null",
          setLength: "",
          equipment: "",
          soundCheckInfo: "",
          performerExpectations: "",
          otherInfo: "",
        }),
      }),
    );

    expect(result).toEqual({ ok: true });

    const updated = await db.query.eventSeries.findFirst({
      where: eq(eventSeries.id, seriesId),
    });
    expect(updated?.isActive).toBe(false);
  });

  it("defaults isActive to true when the field is omitted", async () => {
    const seriesId = await insertSeries("Old Name");

    await action(
      makeArgs({
        seriesId,
        request: makePostRequest({
          _action: "updateSeries",
          name: "Old Name",
          slug: "old-name",
          location: "null",
          setLength: "",
          equipment: "",
          soundCheckInfo: "",
          performerExpectations: "",
          otherInfo: "",
        }),
      }),
    );

    const updated = await db.query.eventSeries.findFirst({
      where: eq(eventSeries.id, seriesId),
    });
    expect(updated?.isActive).toBe(true);
  });

  it("allows saving the series when the slug is unchanged", async () => {
    const seriesId = await insertSeries("Old Name");
    await db
      .update(eventSeries)
      .set({ slug: "old-name" })
      .where(eq(eventSeries.id, seriesId));

    const result = await action(
      makeArgs({
        seriesId,
        request: makePostRequest({
          _action: "updateSeries",
          name: "New Name",
          slug: "old-name",
          location: "null",
          setLength: "",
          equipment: "",
          soundCheckInfo: "",
          performerExpectations: "",
          otherInfo: "",
        }),
      }),
    );

    expect(result).toEqual({ ok: true });
  });
});

// ── action: updateSchedule ────────────────────────────────────────────────────

describe("showcase-edit action — updateSchedule", () => {
  it("saves the series' time zone", async () => {
    const seriesId = await insertSeries();

    await action(
      makeArgs({
        seriesId,
        request: makePostRequest({
          _action: "updateSchedule",
          freq: "monthly",
          day: "SA",
          ordinal: "2",
          startTime: "19:00",
          endTime: "21:00",
          timeZone: "America/New_York",
        }),
      }),
    );

    const updated = await db.query.eventSeries.findFirst({
      where: eq(eventSeries.id, seriesId),
    });
    expect(updated?.timeZone).toBe("America/New_York");
  });

  // The select can only submit real zones, so a bad one is a crafted request;
  // like other schema failures after serverValidate it throws rather than
  // coming back as a form error.
  it("rejects a time zone that doesn't exist", async () => {
    const seriesId = await insertSeries();

    await expect(
      action(
        makeArgs({
          seriesId,
          request: makePostRequest({
            _action: "updateSchedule",
            freq: "monthly",
            day: "SA",
            ordinal: "2",
            startTime: "19:00",
            endTime: "21:00",
            timeZone: "Mars/Olympus_Mons",
          }),
        }),
      ),
    ).rejects.toThrow("Choose a valid time zone");

    const unchanged = await db.query.eventSeries.findFirst({
      where: eq(eventSeries.id, seriesId),
    });
    expect(unchanged?.timeZone).toBe("America/Los_Angeles");
  });

  it("saves the recurrence columns and inserts a history row", async () => {
    const seriesId = await insertSeries();

    const result = await action(
      makeArgs({
        seriesId,
        userId: "u1",
        request: makePostRequest({
          _action: "updateSchedule",
          freq: "monthly",
          day: "SA",
          ordinal: "2",
          startTime: "19:00",
          endTime: "21:00",
        }),
      }),
    );

    expect(result).toEqual({ ok: true });

    const updated = await db.query.eventSeries.findFirst({
      where: eq(eventSeries.id, seriesId),
    });
    expect(updated).toMatchObject({
      recurrenceFreq: "monthly",
      recurrenceWeekday: "SA",
      recurrenceOrdinal: 2,
      recurrenceInterval: 1,
      recurrenceAnchorDate: null,
      recurrenceUntil: null,
      startTime: "19:00:00",
      endTime: "21:00:00",
      timeZone: "America/Los_Angeles",
    });

    const history = await db
      .select()
      .from(seriesScheduleHistory)
      .where(eq(seriesScheduleHistory.seriesId, seriesId));
    expect(history).toHaveLength(1);
    expect(history[0].rrule).toBe("FREQ=MONTHLY;BYDAY=2SA");
    expect(history[0].changedBy).toBe("u1");
  });

  it("records each change as a separate history row", async () => {
    const seriesId = await insertSeries();

    await action(
      makeArgs({
        seriesId,
        request: makePostRequest({
          _action: "updateSchedule",
          freq: "monthly",
          day: "SA",
          ordinal: "2",
          startTime: "19:00",
          endTime: "21:00",
        }),
      }),
    );
    await action(
      makeArgs({
        seriesId,
        request: makePostRequest({
          _action: "updateSchedule",
          freq: "weekly",
          day: "TU",
          ordinal: "1",
          startTime: "20:00",
          endTime: "22:00",
        }),
      }),
    );

    const history = await db
      .select()
      .from(seriesScheduleHistory)
      .where(eq(seriesScheduleHistory.seriesId, seriesId));
    expect(history).toHaveLength(2);
  });

  it("saves an interval and anchor date", async () => {
    const seriesId = await insertSeries();

    const result = await action(
      makeArgs({
        seriesId,
        request: makePostRequest({
          _action: "updateSchedule",
          freq: "monthly",
          day: "SA",
          ordinal: "2",
          interval: "3",
          anchorDate: "2026-06-15",
          startTime: "19:00",
          endTime: "21:00",
        }),
      }),
    );

    expect(result).toEqual({ ok: true });

    const updated = await db.query.eventSeries.findFirst({
      where: eq(eventSeries.id, seriesId),
    });
    expect(updated).toMatchObject({
      recurrenceFreq: "monthly",
      recurrenceOrdinal: 2,
      recurrenceInterval: 3,
      recurrenceAnchorDate: "2026-06-15",
    });
  });

  it("returns a form error when interval > 1 has no anchor date", async () => {
    const seriesId = await insertSeries();

    const result = await action(
      makeArgs({
        seriesId,
        request: makePostRequest({
          _action: "updateSchedule",
          freq: "monthly",
          day: "SA",
          ordinal: "2",
          interval: "3",
          startTime: "19:00",
          endTime: "21:00",
        }),
      }),
    );

    expect(result).toHaveProperty("scheduleFormState");

    const updated = await db.query.eventSeries.findFirst({
      where: eq(eventSeries.id, seriesId),
    });
    expect(updated?.recurrenceFreq).toBeNull();
  });
});

// ── action: updateSeriesTierDefaults ─────────────────────────────────────────────

describe("showcase-edit action — updateSeriesTierDefaults", () => {
  it("sets capacity and price for every tier in one submission", async () => {
    const { seriesId, tierId, otherTierId } = await insertSeriesWithTier();

    const result = await action(
      makeArgs({
        seriesId,
        request: makePostRequest({
          _action: "updateSeriesTierDefaults",
          [`capacity_${tierId}`]: "25",
          [`price_${tierId}`]: "12.50",
          [`capacity_${otherTierId}`]: "",
          [`price_${otherTierId}`]: "",
        }),
      }),
    );

    expect(result).toEqual({ ok: true });
    const rows = await db.query.seriesTierDefaults.findMany({
      where: eq(seriesTierDefaults.seriesId, seriesId),
    });
    expect(rows).toMatchObject(
      expect.arrayContaining([
        expect.objectContaining({
          tierId,
          defaultCapacity: 25,
          defaultPrice: 1250,
        }),
        expect.objectContaining({
          tierId: otherTierId,
          defaultCapacity: null,
          defaultPrice: null,
        }),
      ]),
    );
  });

  it("clears an existing default back to unlimited/free on a blank submission", async () => {
    const { seriesId, tierId } = await insertSeriesWithTier();
    await db
      .insert(seriesTierDefaults)
      .values({ seriesId, tierId, defaultCapacity: 25, defaultPrice: 1250 });

    await action(
      makeArgs({
        seriesId,
        request: makePostRequest({
          _action: "updateSeriesTierDefaults",
          [`capacity_${tierId}`]: "",
          [`price_${tierId}`]: "",
        }),
      }),
    );

    const row = await db.query.seriesTierDefaults.findFirst({
      where: eq(seriesTierDefaults.seriesId, seriesId),
    });
    expect(row).toMatchObject({ defaultCapacity: null, defaultPrice: null });
  });

  it("rejects a capacity below 1, naming the offending tier", async () => {
    const { seriesId, tierId } = await insertSeriesWithTier();

    const result = await action(
      makeArgs({
        seriesId,
        request: makePostRequest({
          _action: "updateSeriesTierDefaults",
          [`capacity_${tierId}`]: "0",
        }),
      }),
    );

    expect(result).toEqual({
      error: "Enter a capacity of 1 or more for Attendee",
    });
  });

  it("rejects a negative price, naming the offending tier", async () => {
    const { seriesId, tierId } = await insertSeriesWithTier();

    const result = await action(
      makeArgs({
        seriesId,
        request: makePostRequest({
          _action: "updateSeriesTierDefaults",
          [`capacity_${tierId}`]: "",
          [`price_${tierId}`]: "-5",
        }),
      }),
    );

    expect(result).toEqual({
      error: "Enter a price of $0 or more for Attendee",
    });
  });

  it("ignores any tierId not belonging to this series' category", async () => {
    const { seriesId, tierId } = await insertSeriesWithTier();
    const bogusTierId = 999999;

    const result = await action(
      makeArgs({
        seriesId,
        request: makePostRequest({
          _action: "updateSeriesTierDefaults",
          [`capacity_${tierId}`]: "",
          [`capacity_${bogusTierId}`]: "999",
        }),
      }),
    );

    expect(result).toEqual({ ok: true });
    const row = await db.query.seriesTierDefaults.findFirst({
      where: eq(seriesTierDefaults.tierId, bogusTierId),
    });
    expect(row).toBeUndefined();
  });
});

// ── loader ────────────────────────────────────────────────────────────────────

type LoaderData = Exclude<Awaited<ReturnType<typeof loader>>, Response>;

function assertLoaderData(
  result: Awaited<ReturnType<typeof loader>>,
): LoaderData {
  if (result instanceof Response) {
    throw new Error("Unexpected redirect from loader");
  }
  return result;
}

describe("showcase-edit loader", () => {
  it("includes the series' current hosts", async () => {
    const seriesId = await insertSeries();
    await db
      .insert(user)
      .values({ id: "u2", email: "host@example.com", name: "Series Hosty" });
    await addSeriesHostByEmail(seriesId, "host@example.com");

    const result = assertLoaderData(await loader(makeArgs({ seriesId })));

    expect(result.hosts).toEqual([
      {
        userId: "u2",
        name: "Series Hosty",
        email: "host@example.com",
        image: null,
        bio: null,
      },
    ]);
  });

  it("returns an empty hosts list for a series with no hosts", async () => {
    const seriesId = await insertSeries();

    const result = assertLoaderData(await loader(makeArgs({ seriesId })));

    expect(result.hosts).toEqual([]);
  });

  it("redirects to login when logged out", async () => {
    const seriesId = await insertSeries();

    const result = await loader(makeArgs({ seriesId, userId: null }));

    expect(result).toBeInstanceOf(Response);
    expect((result as Response).status).toBe(302);
  });

  it("throws 403 for a logged-in user who is neither admin nor series host", async () => {
    const seriesId = await insertSeries();

    await expect(
      loader(makeArgs({ seriesId, roles: [] })),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("succeeds for a series host with no admin roles, but hides host management", async () => {
    const seriesId = await insertSeries();
    await db
      .insert(user)
      .values({ id: "u1", email: "u1@example.com", name: "Series Hosty" });
    await addSeriesHostByEmail(seriesId, "u1@example.com");

    const result = assertLoaderData(
      await loader(makeArgs({ seriesId, roles: [] })),
    );

    expect(result.series.id).toBe(seriesId);
    expect(result.canManageHosts).toBe(false);
  });

  it("sets canManageHosts: true for an admin", async () => {
    const seriesId = await insertSeries();

    const result = assertLoaderData(await loader(makeArgs({ seriesId })));

    expect(result.canManageHosts).toBe(true);
  });
});

// ── action: series hosts ──────────────────────────────────────────────────────

describe("showcase-edit action — series hosts", () => {
  it("addSeriesHost adds a host by email", async () => {
    const seriesId = await insertSeries();
    await db
      .insert(user)
      .values({ id: "u2", email: "host@example.com", name: "Series Hosty" });

    const result = await action(
      makeArgs({
        seriesId,
        request: makePostRequest({
          _action: "addSeriesHost",
          email: "host@example.com",
        }),
      }),
    );

    expect(result).toEqual({ ok: true });
  });

  it("addSeriesHost adds a host by userId", async () => {
    const seriesId = await insertSeries();
    await db
      .insert(user)
      .values({ id: "u2", email: "host@example.com", name: "Series Hosty" });

    const result = await action(
      makeArgs({
        seriesId,
        request: makePostRequest({
          _action: "addSeriesHost",
          userId: "u2",
        }),
      }),
    );

    expect(result).toEqual({ ok: true });
    expect(await isSeriesHost(seriesId, "u2")).toBe(true);
  });

  it("addSeriesHost returns an error when no account has that email", async () => {
    const seriesId = await insertSeries();

    const result = await action(
      makeArgs({
        seriesId,
        request: makePostRequest({
          _action: "addSeriesHost",
          email: "nobody@example.com",
        }),
      }),
    );

    expect(result).toEqual({
      error: "No account found with email nobody@example.com",
    });
  });

  it("removeSeriesHost removes a host", async () => {
    const seriesId = await insertSeries();
    await db
      .insert(user)
      .values({ id: "u2", email: "host@example.com", name: "Series Hosty" });
    await addSeriesHostByEmail(seriesId, "host@example.com");

    const result = await action(
      makeArgs({
        seriesId,
        request: makePostRequest({
          _action: "removeSeriesHost",
          userId: "u2",
        }),
      }),
    );

    expect(result).toEqual({ ok: true });

    const afterRemoval = assertLoaderData(await loader(makeArgs({ seriesId })));
    expect(afterRemoval.hosts).toEqual([]);
  });

  it("throws 403 for a non-admin series host trying to add a series host", async () => {
    const seriesId = await insertSeries();
    await db
      .insert(user)
      .values({ id: "u1", email: "u1@example.com", name: "Series Hosty" });
    await addSeriesHostByEmail(seriesId, "u1@example.com");
    await db
      .insert(user)
      .values({ id: "u3", email: "another@example.com", name: "Another" });

    await expect(
      action(
        makeArgs({
          seriesId,
          roles: [],
          request: makePostRequest({
            _action: "addSeriesHost",
            email: "another@example.com",
          }),
        }),
      ),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("throws 403 for a non-admin series host trying to remove a series host", async () => {
    const seriesId = await insertSeries();
    await db
      .insert(user)
      .values({ id: "u1", email: "u1@example.com", name: "Series Hosty" });
    await addSeriesHostByEmail(seriesId, "u1@example.com");

    await expect(
      action(
        makeArgs({
          seriesId,
          roles: [],
          request: makePostRequest({
            _action: "removeSeriesHost",
            userId: "u1",
          }),
        }),
      ),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("throws 403 for a logged-in user who is neither admin nor series host", async () => {
    const seriesId = await insertSeries();

    await expect(
      action(
        makeArgs({
          seriesId,
          roles: [],
          request: makePostRequest({ _action: "addSeriesHost", email: "x" }),
        }),
      ),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("allows a non-admin series host to edit series info (not just host management)", async () => {
    const seriesId = await insertSeries("Old Name");
    await db
      .insert(user)
      .values({ id: "u1", email: "u1@example.com", name: "Series Hosty" });
    await addSeriesHostByEmail(seriesId, "u1@example.com");

    const result = await action(
      makeArgs({
        seriesId,
        roles: [],
        request: makePostRequest({
          _action: "updateSeries",
          name: "New Name",
          slug: "new-name",
          location: "null",
          setLength: "",
          equipment: "",
          soundCheckInfo: "",
          performerExpectations: "",
          otherInfo: "",
        }),
      }),
    );

    expect(result).toEqual({ ok: true });
  });
});

describe("showcase-edit action — series grants", () => {
  it("addGrant grants review_applications scoped to this series", async () => {
    const seriesId = await insertSeries();
    await db
      .insert(user)
      .values({ id: "u2", email: "reviewer@example.com", name: "Reviewer" });

    const result = await action(
      makeArgs({
        seriesId,
        request: makePostRequest({
          _action: "addGrant",
          email: "reviewer@example.com",
          capability: "review_applications",
        }),
      }),
    );

    expect(result).toEqual({ ok: true });
    const grants = await db
      .select()
      .from(capabilityGrants)
      .where(
        and(
          eq(capabilityGrants.scopeType, "series"),
          eq(capabilityGrants.scopeId, seriesId),
        ),
      );
    expect(grants).toMatchObject([
      { userId: "u2", capability: "review_applications" },
    ]);
  });

  it("addGrant grants both capabilities at once from a comma-separated capability field", async () => {
    const seriesId = await insertSeries();
    await db
      .insert(user)
      .values({ id: "u2", email: "both@example.com", name: "Both" });

    const result = await action(
      makeArgs({
        seriesId,
        request: makePostRequest({
          _action: "addGrant",
          email: "both@example.com",
          capability: "review_applications,manage_events",
        }),
      }),
    );

    expect(result).toEqual({ ok: true });
    const grants = await db
      .select()
      .from(capabilityGrants)
      .where(
        and(
          eq(capabilityGrants.scopeType, "series"),
          eq(capabilityGrants.scopeId, seriesId),
        ),
      );
    expect(grants.map((g) => g.capability).sort()).toEqual([
      "manage_events",
      "review_applications",
    ]);
  });

  it("addGrant returns an error when no account has that email", async () => {
    const seriesId = await insertSeries();

    const result = await action(
      makeArgs({
        seriesId,
        request: makePostRequest({
          _action: "addGrant",
          email: "nobody@example.com",
          capability: "review_applications",
        }),
      }),
    );

    expect(result).toEqual({
      error: "No account found with email nobody@example.com",
    });
  });

  it("removeGrant removes a grant", async () => {
    const seriesId = await insertSeries();
    await db
      .insert(user)
      .values({ id: "u2", email: "reviewer@example.com", name: "Reviewer" });
    const [grant] = await db
      .insert(capabilityGrants)
      .values({
        userId: "u2",
        capability: "review_applications",
        scopeType: "series",
        scopeId: seriesId,
      })
      .returning();

    const result = await action(
      makeArgs({
        seriesId,
        request: makePostRequest({
          _action: "removeGrant",
          grantId: String(grant.id),
        }),
      }),
    );

    expect(result).toEqual({ ok: true });
    const remaining = await db
      .select()
      .from(capabilityGrants)
      .where(eq(capabilityGrants.id, grant.id));
    expect(remaining).toHaveLength(0);
  });

  it("throws 403 for a non-admin series host trying to add a grant", async () => {
    const seriesId = await insertSeries();
    await db
      .insert(user)
      .values({ id: "u1", email: "u1@example.com", name: "Series Hosty" });
    await addSeriesHostByEmail(seriesId, "u1@example.com");
    await db
      .insert(user)
      .values({ id: "u3", email: "another@example.com", name: "Another" });

    await expect(
      action(
        makeArgs({
          seriesId,
          roles: [],
          request: makePostRequest({
            _action: "addGrant",
            email: "another@example.com",
            capability: "review_applications",
          }),
        }),
      ),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("throws 403 for a non-admin series host trying to remove a grant", async () => {
    const seriesId = await insertSeries();
    await db
      .insert(user)
      .values({ id: "u1", email: "u1@example.com", name: "Series Hosty" });
    await addSeriesHostByEmail(seriesId, "u1@example.com");
    await db
      .insert(user)
      .values({ id: "u2", email: "reviewer@example.com", name: "Reviewer" });
    const [grant] = await db
      .insert(capabilityGrants)
      .values({
        userId: "u2",
        capability: "review_applications",
        scopeType: "series",
        scopeId: seriesId,
      })
      .returning();

    await expect(
      action(
        makeArgs({
          seriesId,
          roles: [],
          request: makePostRequest({
            _action: "removeGrant",
            grantId: String(grant.id),
          }),
        }),
      ),
    ).rejects.toMatchObject({ status: 403 });
  });
});
