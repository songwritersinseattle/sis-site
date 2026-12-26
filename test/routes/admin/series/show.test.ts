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
import { loader, action } from "~/routes/admin/series/show";
import { userContext } from "~/lib/auth-context";
import {
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  stubDbTransactions,
  db,
  insertTestUser,
} from "~/test/db";

// ── module mocks ──────────────────────────────────────────────────────────────

vi.mock("react-router", () => ({
  createContext: () => ({}),
  redirect: (url: string) =>
    new Response(null, { status: 302, headers: { Location: url } }),
  Link: () => null,
  useFetcher: () => ({ Form: () => null, state: "idle", data: undefined }),
}));

const createRefund = vi.hoisted(() =>
  vi.fn<() => Promise<{ id: string }>>(async () => ({ id: "re_test_1" })),
);
vi.mock("~/lib/stripe.server", () => ({
  getStripeClient: () => ({ refunds: { create: createRefund } }),
}));

vi.mock("~/components/Button", () => ({ Button: () => null }));
vi.mock("~/components/ConfirmDialog", () => ({ ConfirmDialog: () => null }));

vi.mock("~/lib/auth-context", () => ({
  userContext: { _key: "user" },
  abilityContext: { _key: "ability" },
}));

vi.mock("~/lib/events/schedule", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/lib/events/schedule")>()),
  describeRRule: () => "every month on 2nd Saturday",
  mergeScheduleWithEvents: () => [],
}));

// acceptPerformerRequestAndNotify/rejectPerformerRequestAndNotify
// (applicationNotifications.server.ts) pull in emails.server.ts's
// env-validated mail transport — mocked so this file doesn't need real
// env vars just to import the route module.
vi.mock("~/lib/events/emails.server", () => ({
  notifyEventReviewers: vi
    .fn<() => Promise<void>>()
    .mockResolvedValue(undefined),
  sendHostApplicationDecidedNotification: vi
    .fn<() => Promise<void>>()
    .mockResolvedValue(undefined),
}));

// ── imports after mocks ───────────────────────────────────────────────────────

import {
  eventSeries,
  eventCategories,
  payments,
  registrations,
  eventTierFields,
  registrationTierFields,
  registrationTiers,
  events,
  registrationRequests,
  seriesTierFields,
  user,
} from "~/lib/db/schema";
import { and, eq } from "drizzle-orm";
import { addSeriesHostByEmail, getEventHosts } from "~/lib/events/hosts.server";
import { eventTimes } from "~/test/events";
import { eventLocalSchedule } from "~/lib/events/eventTime";

async function insertShowcaseCategory() {
  const [cat] = await db
    .insert(eventCategories)
    .values({ name: "Showcase", slug: "showcase" })
    .onConflictDoUpdate({
      target: eventCategories.slug,
      set: { name: "Showcase" },
    })
    .returning({ id: eventCategories.id });
  const [tier] = await db
    .insert(registrationTiers)
    .values({
      categoryId: cat.id,
      name: "Performer",
      slug: "performer",
      requiresApproval: true,
      isPublic: true,
      sortOrder: 0,
    })
    .onConflictDoUpdate({
      target: [registrationTiers.categoryId, registrationTiers.slug],
      set: { name: "Performer" },
    })
    .returning({ id: registrationTiers.id });
  await db
    .insert(registrationTierFields)
    .values([
      {
        tierId: tier.id,
        slug: "artistName",
        sortOrder: 0,
        label: "Artist Name",
        role: "name",
      },
      {
        tierId: tier.id,
        slug: "email",
        sortOrder: 1,
        label: "Email",
        role: "email",
      },
    ])
    .onConflictDoNothing();
  return { categoryId: cat.id, performerTierId: tier.id };
}

async function insertEventForSeries(
  seriesId: number,
  date: string,
  status: "scheduled" | "cancelled" | "rescheduled" = "scheduled",
) {
  const [evt] = await db
    .insert(events)
    .values({
      seriesId,
      originalDate: date,
      ...eventTimes({ date, startTime: "19:00:00", endTime: "21:00:00" }),
      status,
    })
    .returning({ id: events.id });
  return evt.id;
}

// This event's own copy of a tier's fields (#178) — what the app actually
// reads at request-display time now, so a fixture that wants a tier's
// questions to resolve a request's name/tierName has to seed this instead
// of (or as well as) registrationTierFields.
async function insertEventTierFields(
  eventId: number,
  tierId: number,
  fields: { slug: string; label: string; role?: "name" | "email" | "url" }[],
) {
  // After whatever fields this event already has for the tier.
  const existing = await db.$count(
    eventTierFields,
    and(
      eq(eventTierFields.eventId, eventId),
      eq(eventTierFields.tierId, tierId),
    ),
  );
  await db.insert(eventTierFields).values(
    fields.map((field, index) => ({
      eventId,
      tierId,
      sortOrder: existing + index,
      ...field,
    })),
  );
}

// ── test database lifecycle ───────────────────────────────────────────────────

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
beforeEach(() => createRefund.mockClear());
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
    set: (key: unknown, value: unknown) => {
      store.set(key, value);
    },
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makeArgs(opts: {
  seriesId: string | number;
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
  return new Request("http://localhost/admin/events/series/1", {
    method: "POST",
    body: formData,
  });
}

async function insertSeries(name = "Test Series", rrule: string | null = null) {
  const [series] = await db
    .insert(eventSeries)
    .values({
      name,
      ...recurrenceColumnsFor(rrule),
      startTime: "19:00:00",
      endTime: "21:00:00",
    })
    .returning({ id: eventSeries.id });
  return series.id;
}

// A real RRULE + a date that's actually an occurrence of it, so tests that
// exercise resolveEventByDate's rrule-occurrence check (used by cancelEvent/
// uncancelEvent to implicitly materialize a not-yet-created occurrence)
// reflect a date the series would actually generate.
const VALID_RRULE = "FREQ=MONTHLY;BYDAY=2SA";
const VALID_RRULE_DATE = "2026-06-13";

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

describe("showcase-detail loader", () => {
  it("returns the series, requests, and events", async () => {
    const seriesId = await insertSeries("Couth Buzzard");
    const { categoryId, performerTierId } = await insertShowcaseCategory();
    await db
      .update(eventSeries)
      .set({ categoryId })
      .where(eq(eventSeries.id, seriesId));
    const eventId = await insertEventForSeries(
      seriesId,
      "2025-06-14",
      "cancelled",
    );
    await insertEventTierFields(eventId, performerTierId, [
      { slug: "artistName", label: "Artist Name", role: "name" },
      { slug: "email", label: "Email", role: "email" },
    ]);
    await db.insert(registrationRequests).values({
      eventId,
      tierId: performerTierId,
      userId: null,
      status: "pending",
      additionalInfo: {
        answers: { artistName: "The Band", email: "band@example.com" },
      },
    });

    const result = assertLoaderData(await loader(makeArgs({ seriesId })));

    expect(result.series.name).toBe("Couth Buzzard");
    expect(result.requests).toHaveLength(1);
    expect(result.requests[0].name).toBe("The Band");
    expect(result.events).toHaveLength(1);
    expect(result.events[0].status).toBe("cancelled");
  });

  it("returns requests ordered by createdAt ascending", async () => {
    const seriesId = await insertSeries();
    const { categoryId, performerTierId } = await insertShowcaseCategory();
    await db
      .update(eventSeries)
      .set({ categoryId })
      .where(eq(eventSeries.id, seriesId));
    const eventId = await insertEventForSeries(seriesId, "2025-09-01");
    await insertEventTierFields(eventId, performerTierId, [
      { slug: "artistName", label: "Artist Name", role: "name" },
      { slug: "email", label: "Email", role: "email" },
    ]);
    await db.insert(registrationRequests).values({
      eventId,
      tierId: performerTierId,
      userId: null,
      status: "pending",
      additionalInfo: {
        answers: { artistName: "Earlier", email: "earlier@example.com" },
      },
    });
    await db.insert(registrationRequests).values({
      eventId,
      tierId: performerTierId,
      userId: null,
      status: "pending",
      additionalInfo: {
        answers: { artistName: "Later", email: "later@example.com" },
      },
    });

    const result = assertLoaderData(await loader(makeArgs({ seriesId })));

    expect(result.requests[0].name).toBe("Earlier");
    expect(result.requests[1].name).toBe("Later");
  });

  it("includes requests against a second approval-required tier, tagged with its tier name", async () => {
    const seriesId = await insertSeries("Couth Buzzard");
    const { categoryId, performerTierId } = await insertShowcaseCategory();
    await db
      .update(eventSeries)
      .set({ categoryId })
      .where(eq(eventSeries.id, seriesId));
    const [headlinerTier] = await db
      .insert(registrationTiers)
      .values({
        categoryId,
        name: "Headliner",
        slug: "headliner",
        requiresApproval: true,
        isPublic: true,
        sortOrder: 1,
      })
      .returning({ id: registrationTiers.id });
    const eventId = await insertEventForSeries(seriesId, "2025-06-14");
    await insertEventTierFields(eventId, performerTierId, [
      { slug: "artistName", label: "Artist Name", role: "name" },
      { slug: "email", label: "Email", role: "email" },
    ]);
    await insertEventTierFields(eventId, headlinerTier.id, [
      { slug: "artistName", label: "Artist Name", role: "name" },
      { slug: "email", label: "Email", role: "email" },
    ]);
    await db.insert(registrationRequests).values([
      {
        eventId,
        tierId: performerTierId,
        userId: null,
        status: "pending",
        additionalInfo: {
          answers: { artistName: "Opener", email: "opener@example.com" },
        },
      },
      {
        eventId,
        tierId: headlinerTier.id,
        userId: null,
        status: "pending",
        additionalInfo: {
          answers: {
            artistName: "Headliner Act",
            email: "headliner@example.com",
          },
        },
      },
    ]);

    const result = assertLoaderData(await loader(makeArgs({ seriesId })));

    expect(result.requests).toHaveLength(2);
    const headlinerRequest = result.requests.find(
      (r) => r.name === "Headliner Act",
    );
    expect(headlinerRequest?.tierName).toBe("Headliner");
    const performerRequest = result.requests.find((r) => r.name === "Opener");
    expect(performerRequest?.tierName).toBe("Performer");
  });

  it("throws 404 when the series does not exist", async () => {
    await expect(loader(makeArgs({ seriesId: 9999 }))).rejects.toMatchObject({
      status: 404,
    });
  });

  it("throws 404 when seriesId is not a valid number", async () => {
    await expect(
      loader(makeArgs({ seriesId: "not-a-number" })),
    ).rejects.toMatchObject({ status: 404 });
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

  it("succeeds for a series host with no admin roles", async () => {
    const seriesId = await insertSeries();
    await db
      .insert(user)
      .values({ id: "u1", email: "u1@example.com", name: "Series Hosty" });
    await addSeriesHostByEmail(seriesId, "u1@example.com");

    const result = assertLoaderData(
      await loader(makeArgs({ seriesId, roles: [] })),
    );

    expect(result.series.id).toBe(seriesId);
  });

  // Review rights are per-event (#181/#269's granular grants), not implied
  // by canManageSeries the way they used to be when this route only ran
  // behind the site-admin-only layout — so a host who can manage the series
  // but whose category restricts review to an explicit grant shouldn't be
  // marked reviewable just because they showed up on this page at all.
  it("computes canReviewByEventId per event rather than assuming series-wide review rights", async () => {
    const seriesId = await insertSeries();
    const { categoryId, performerTierId } = await insertShowcaseCategory();
    await db
      .update(eventCategories)
      .set({ hostReviewDefault: "restricted" })
      .where(eq(eventCategories.id, categoryId));
    await db
      .update(eventSeries)
      .set({ categoryId })
      .where(eq(eventSeries.id, seriesId));
    await db
      .insert(user)
      .values({ id: "u1", email: "u1@example.com", name: "Series Hosty" });
    await addSeriesHostByEmail(seriesId, "u1@example.com");
    const eventId = await insertEventForSeries(seriesId, "2025-06-14");
    await insertEventTierFields(eventId, performerTierId, [
      { slug: "artistName", label: "Artist Name", role: "name" },
      { slug: "email", label: "Email", role: "email" },
    ]);
    await db.insert(registrationRequests).values({
      eventId,
      tierId: performerTierId,
      userId: null,
      status: "pending",
      additionalInfo: {
        answers: { artistName: "The Band", email: "band@example.com" },
      },
    });

    const result = assertLoaderData(
      await loader(makeArgs({ seriesId, roles: [] })),
    );

    expect(result.canReviewByEventId[eventId]).toBe(false);
  });
});

// ── action: createEvent ───────────────────────────────────────────────────────

describe("showcase-detail action — createEvent", () => {
  it("refuses to create an event for a series with no start and end time yet", async () => {
    const [series] = await db
      .insert(eventSeries)
      .values({ name: "Unscheduled", startTime: null, endTime: null })
      .returning({ id: eventSeries.id });

    await expect(
      action(
        makeArgs({
          seriesId: series.id,
          request: makePostRequest({
            _action: "createEvent",
            originalDate: "2099-01-10",
          }),
        }),
      ),
    ).rejects.toMatchObject({ status: 400 });

    expect(
      await db.query.events.findMany({ where: eq(events.seriesId, series.id) }),
    ).toHaveLength(0);
  });

  it("materializes a hidden draft seeded from the series and redirects to its manage page", async () => {
    const [series] = await db
      .insert(eventSeries)
      .values({
        name: "Couth Buzzard",
        ...recurrenceColumnsFor(VALID_RRULE),
        startTime: "19:00:00",
        endTime: "21:00:00",
        description: "Monthly showcase",
        isPublic: true,
        customFields: { equipment: "House PA available" },
      })
      .returning({ id: eventSeries.id });

    const result = await action(
      makeArgs({
        seriesId: series.id,
        request: makePostRequest({
          _action: "createEvent",
          originalDate: VALID_RRULE_DATE,
        }),
      }),
    );

    const created = await db.query.events.findFirst({
      where: eq(events.seriesId, series.id),
    });
    expect(created).toBeTruthy();
    expect(result).toBeInstanceOf(Response);
    expect((result as Response).headers.get("Location")).toBe(
      `/events/${created!.id}/manage`,
    );
    expect(created!.title).toBe("Couth Buzzard");
    expect(created!.originalDate).toBe(VALID_RRULE_DATE);
    expect(eventLocalSchedule(created!).date).toBe(VALID_RRULE_DATE);
    expect(created!.status).toBe("scheduled");
    expect(eventLocalSchedule(created!).startTime).toBe("19:00");
    expect(created!.description).toBe("Monthly showcase");
    expect(created!.customFields).toEqual({ equipment: "House PA available" });
    // A new event starts as a draft even when the series is live.
    expect(created!.isPublic).toBe(false);
  });

  it("allows a one-off date for a series with no rrule", async () => {
    const seriesId = await insertSeries("No Schedule Series", null);

    await action(
      makeArgs({
        seriesId,
        request: makePostRequest({
          _action: "createEvent",
          originalDate: "2026-08-01",
        }),
      }),
    );

    const created = await db.query.events.findFirst({
      where: eq(events.seriesId, seriesId),
    });
    expect(created?.originalDate).toBe("2026-08-01");
  });

  it("allows a date that is not an occurrence of the series' rrule", async () => {
    const seriesId = await insertSeries("Couth Buzzard", VALID_RRULE);

    await action(
      makeArgs({
        seriesId,
        request: makePostRequest({
          _action: "createEvent",
          originalDate: "2026-06-15",
        }),
      }),
    );

    const created = await db.query.events.findFirst({
      where: eq(events.seriesId, seriesId),
    });
    expect(created?.originalDate).toBe("2026-06-15");
  });

  it("redirects to the existing event instead of creating a second one", async () => {
    const seriesId = await insertSeries("Couth Buzzard", VALID_RRULE);
    const [existing] = await db
      .insert(events)
      .values({
        seriesId,
        originalDate: VALID_RRULE_DATE,
        ...eventTimes({
          date: VALID_RRULE_DATE,
          startTime: "19:00:00",
          endTime: "21:00:00",
        }),
        status: "scheduled",
      })
      .returning();

    const result = await action(
      makeArgs({
        seriesId,
        request: makePostRequest({
          _action: "createEvent",
          originalDate: VALID_RRULE_DATE,
        }),
      }),
    );

    expect((result as Response).headers.get("Location")).toBe(
      `/events/${existing.id}/manage`,
    );
    const rows = await db
      .select()
      .from(events)
      .where(eq(events.seriesId, seriesId));
    expect(rows).toHaveLength(1);
  });

  it("copies the series' current hosts onto the newly created event", async () => {
    const seriesId = await insertSeries("Couth Buzzard", null);
    await db
      .insert(user)
      .values({ id: "u1", email: "host@example.com", name: "Series Hosty" });
    await addSeriesHostByEmail(seriesId, "host@example.com");

    await action(
      makeArgs({
        seriesId,
        request: makePostRequest({
          _action: "createEvent",
          originalDate: "2026-08-01",
        }),
      }),
    );

    const created = await db.query.events.findFirst({
      where: eq(events.seriesId, seriesId),
    });
    const hosts = await getEventHosts(created!.id);
    expect(hosts.map((h) => h.userId)).toEqual(["u1"]);
  });

  it("throws 404 for a malformed date", async () => {
    const seriesId = await insertSeries("Test Series", null);

    await expect(
      action(
        makeArgs({
          seriesId,
          request: makePostRequest({
            _action: "createEvent",
            originalDate: "not-a-date",
          }),
        }),
      ),
    ).rejects.toMatchObject({ status: 404 });
  });
});

// ── action: cancelEvent ───────────────────────────────────────────────────────

describe("showcase-detail action — cancelEvent", () => {
  it("inserts a new cancelled event row and returns { ok: true }", async () => {
    const seriesId = await insertSeries("Test Series", VALID_RRULE);

    const result = await action(
      makeArgs({
        seriesId,
        request: makePostRequest({
          _action: "cancelEvent",
          originalDate: VALID_RRULE_DATE,
        }),
      }),
    );

    expect(result).toEqual({ ok: true });

    const eventRows = await db
      .select()
      .from(events)
      .where(eq(events.seriesId, seriesId));
    expect(eventRows).toHaveLength(1);
    expect(eventRows[0].originalDate).toBe(VALID_RRULE_DATE);
    expect(eventLocalSchedule(eventRows[0]).date).toBe(VALID_RRULE_DATE);
    expect(eventRows[0].status).toBe("cancelled");
    // Materializing the occurrence also writes its instants (#389).
    expect(eventRows[0].timeZone).toBe("America/Los_Angeles");
    expect(eventRows[0].startsAt?.toISOString()).toBe(
      "2026-06-14T02:00:00.000Z",
    );
  });

  it("copies the series' current hosts onto the newly materialized event", async () => {
    const seriesId = await insertSeries("Test Series", VALID_RRULE);
    await db
      .insert(user)
      .values({ id: "u1", email: "host@example.com", name: "Series Hosty" });
    await addSeriesHostByEmail(seriesId, "host@example.com");

    await action(
      makeArgs({
        seriesId,
        request: makePostRequest({
          _action: "cancelEvent",
          originalDate: VALID_RRULE_DATE,
        }),
      }),
    );

    const eventRow = await db.query.events.findFirst({
      where: eq(events.seriesId, seriesId),
    });
    const hosts = await getEventHosts(eventRow!.id);
    expect(hosts.map((h) => h.userId)).toEqual(["u1"]);
  });

  it("updates an existing rescheduled event to cancelled", async () => {
    const seriesId = await insertSeries();
    await db.insert(events).values({
      seriesId,
      originalDate: "2025-06-14",
      ...eventTimes({
        date: "2025-06-21",
        startTime: "19:00:00",
        endTime: "21:00:00",
      }),
      status: "rescheduled",
    });

    await action(
      makeArgs({
        seriesId,
        request: makePostRequest({
          _action: "cancelEvent",
          originalDate: "2025-06-14",
        }),
      }),
    );

    const eventRows = await db
      .select()
      .from(events)
      .where(eq(events.seriesId, seriesId));
    expect(eventRows).toHaveLength(1);
    expect(eventRows[0].status).toBe("cancelled");
    expect(eventLocalSchedule(eventRows[0]).date).toBe("2025-06-14"); // reset to originalDate
  });

  it("cancels the event's registrations and refunds captured payments", async () => {
    const seriesId = await insertSeries();
    const { performerTierId } = await insertShowcaseCategory();
    const [event] = await db
      .insert(events)
      .values({
        seriesId,
        originalDate: "2025-06-14",
        ...eventTimes({
          date: "2025-06-14",
          startTime: "19:00:00",
          endTime: "21:00:00",
        }),
        status: "scheduled",
      })
      .returning({ id: events.id });
    await db
      .insert(user)
      .values({ id: "attendee1", email: "a1@example.com", name: "Attendee" });
    const [reg] = await db
      .insert(registrations)
      .values({
        eventId: event.id,
        tierId: performerTierId,
        userId: "attendee1",
        status: "confirmed",
      })
      .returning({ id: registrations.id });
    await db.insert(payments).values({
      registrationId: reg.id,
      stripePaymentIntentId: "pi_test_series_cancel",
      amount: 1000,
      status: "succeeded",
    });

    await action(
      makeArgs({
        seriesId,
        request: makePostRequest({
          _action: "cancelEvent",
          originalDate: "2025-06-14",
        }),
      }),
    );

    const updatedReg = await db.query.registrations.findFirst({
      where: eq(registrations.id, reg.id),
    });
    expect(updatedReg?.status).toBe("cancelled");
    expect(createRefund).toHaveBeenCalledWith({
      payment_intent: "pi_test_series_cancel",
      amount: 1000,
    });
  });
});

// ── action: rescheduleEvent ───────────────────────────────────────────────────

describe("showcase-detail action — rescheduleEvent", () => {
  it("inserts a new rescheduled event and returns { ok: true }", async () => {
    const seriesId = await insertSeries();

    const result = await action(
      makeArgs({
        seriesId,
        request: makePostRequest({
          _action: "rescheduleEvent",
          originalDate: "2025-06-14",
          newDate: "2025-06-21",
        }),
      }),
    );

    expect(result).toEqual({ ok: true });

    const eventRows = await db
      .select()
      .from(events)
      .where(eq(events.seriesId, seriesId));
    expect(eventRows).toHaveLength(1);
    expect(eventRows[0].originalDate).toBe("2025-06-14");
    expect(eventLocalSchedule(eventRows[0]).date).toBe("2025-06-21");
    expect(eventRows[0].status).toBe("rescheduled");
  });

  it("copies the series' current hosts onto the newly rescheduled event", async () => {
    const seriesId = await insertSeries();
    await db
      .insert(user)
      .values({ id: "u1", email: "host@example.com", name: "Series Hosty" });
    await addSeriesHostByEmail(seriesId, "host@example.com");

    await action(
      makeArgs({
        seriesId,
        request: makePostRequest({
          _action: "rescheduleEvent",
          originalDate: "2025-06-14",
          newDate: "2025-06-21",
        }),
      }),
    );

    const eventRow = await db.query.events.findFirst({
      where: eq(events.seriesId, seriesId),
    });
    const hosts = await getEventHosts(eventRow!.id);
    expect(hosts.map((h) => h.userId)).toEqual(["u1"]);
  });

  it("copies the series' own tier fields onto the newly rescheduled event (#178)", async () => {
    const seriesId = await insertSeries();
    const { categoryId, performerTierId } = await insertShowcaseCategory();
    await db
      .update(eventSeries)
      .set({ categoryId })
      .where(eq(eventSeries.id, seriesId));
    await db.insert(seriesTierFields).values({
      seriesId,
      tierId: performerTierId,
      slug: "artistName",
      sortOrder: 0,
      label: "Artist Name",
      role: "name",
    });

    await action(
      makeArgs({
        seriesId,
        request: makePostRequest({
          _action: "rescheduleEvent",
          originalDate: "2025-06-14",
          newDate: "2025-06-21",
        }),
      }),
    );

    const eventRow = await db.query.events.findFirst({
      where: eq(events.seriesId, seriesId),
    });
    const fields = await db
      .select()
      .from(eventTierFields)
      .where(eq(eventTierFields.eventId, eventRow!.id));
    expect(fields).toMatchObject([
      { slug: "artistName", label: "Artist Name" },
    ]);
  });

  it("updates an existing cancelled event to rescheduled with the new date", async () => {
    const seriesId = await insertSeries();
    await db.insert(events).values({
      seriesId,
      originalDate: "2025-06-14",
      ...eventTimes({
        date: "2025-06-14",
        startTime: "19:00:00",
        endTime: "21:00:00",
      }),
      status: "cancelled",
    });

    await action(
      makeArgs({
        seriesId,
        request: makePostRequest({
          _action: "rescheduleEvent",
          originalDate: "2025-06-14",
          newDate: "2025-07-05",
        }),
      }),
    );

    const eventRows = await db
      .select()
      .from(events)
      .where(eq(events.seriesId, seriesId));
    expect(eventRows).toHaveLength(1);
    expect(eventRows[0].status).toBe("rescheduled");
    expect(eventLocalSchedule(eventRows[0]).date).toBe("2025-07-05");
  });
});

// ── action: uncancelEvent ─────────────────────────────────────────────────────

describe("showcase-detail action — uncancelEvent", () => {
  it("resets a cancelled event back to scheduled status", async () => {
    const seriesId = await insertSeries();
    await db.insert(events).values({
      seriesId,
      originalDate: "2025-06-14",
      ...eventTimes({
        date: "2025-06-14",
        startTime: "19:00:00",
        endTime: "21:00:00",
      }),
      status: "cancelled",
    });

    const result = await action(
      makeArgs({
        seriesId,
        request: makePostRequest({
          _action: "uncancelEvent",
          originalDate: "2025-06-14",
        }),
      }),
    );

    expect(result).toEqual({ ok: true });

    const eventRows = await db
      .select()
      .from(events)
      .where(eq(events.seriesId, seriesId));
    expect(eventRows).toHaveLength(1);
    expect(eventRows[0].status).toBe("scheduled");
    expect(eventRows[0].originalDate).toBe("2025-06-14");
  });
});

// ── action: authorization ─────────────────────────────────────────────────────

describe("showcase-detail action — authorization", () => {
  it("throws 403 for a logged-in user who is neither admin nor series host", async () => {
    const seriesId = await insertSeries("Test Series", VALID_RRULE);

    await expect(
      action(
        makeArgs({
          seriesId,
          roles: [],
          request: makePostRequest({
            _action: "cancelEvent",
            originalDate: VALID_RRULE_DATE,
          }),
        }),
      ),
    ).rejects.toMatchObject({ status: 403 });
  });
});

// ── action: approveRequest / rejectRequest / reassignRequest ─────────────────

describe("showcase-detail action — approveRequest / rejectRequest / reassignRequest", () => {
  async function insertPendingRequest(
    hostReviewDefault: "allowed" | "restricted",
  ) {
    const seriesId = await insertSeries();
    const { categoryId, performerTierId } = await insertShowcaseCategory();
    await db
      .update(eventCategories)
      .set({ hostReviewDefault })
      .where(eq(eventCategories.id, categoryId));
    await db
      .update(eventSeries)
      .set({ categoryId })
      .where(eq(eventSeries.id, seriesId));
    await db
      .insert(user)
      .values({ id: "u1", email: "u1@example.com", name: "Series Hosty" });
    await addSeriesHostByEmail(seriesId, "u1@example.com");
    const eventId = await insertEventForSeries(seriesId, "2025-06-14");
    await insertEventTierFields(eventId, performerTierId, [
      { slug: "artistName", label: "Artist Name", role: "name" },
      { slug: "email", label: "Email", role: "email" },
    ]);
    const [req] = await db
      .insert(registrationRequests)
      .values({
        eventId,
        tierId: performerTierId,
        userId: await insertTestUser(),
        status: "pending",
        additionalInfo: {
          answers: { artistName: "The Band", email: "band@example.com" },
        },
      })
      .returning({ id: registrationRequests.id });
    return { seriesId, requestId: req.id };
  }

  // A series host can canManageSeries this page (the top-level gate) without
  // being allowed to review this particular event's applications — those
  // are two different capabilities (#181/#269) — so the action must check
  // review rights per request, not just fall back on the page-level gate.
  it("throws 403 when a series host can manage but not review this event's category", async () => {
    const { seriesId, requestId } = await insertPendingRequest("restricted");

    await expect(
      action(
        makeArgs({
          seriesId,
          roles: [],
          request: makePostRequest({
            _action: "approveRequest",
            requestId: String(requestId),
          }),
        }),
      ),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("allows a series host to approve when the category allows host review", async () => {
    const { seriesId, requestId } = await insertPendingRequest("allowed");

    await action(
      makeArgs({
        seriesId,
        roles: [],
        request: makePostRequest({
          _action: "approveRequest",
          requestId: String(requestId),
        }),
      }),
    );

    const req = await db.query.registrationRequests.findFirst({
      where: eq(registrationRequests.id, requestId),
    });
    expect(req?.status).toBe("accepted");
  });
});

// ── action: unknown _action ───────────────────────────────────────────────────

// ── action: addSeriesTierField / deleteSeriesTierField ───────────────────────

describe("showcase-detail action — addSeriesTierField / deleteSeriesTierField", () => {
  async function insertSeriesWithTier() {
    const seriesId = await insertSeries();
    const { categoryId, performerTierId } = await insertShowcaseCategory();
    await db
      .update(eventSeries)
      .set({ categoryId })
      .where(eq(eventSeries.id, seriesId));
    return { seriesId, categoryId, tierId: performerTierId };
  }

  async function findFields(seriesId: number, tierId: number) {
    return db
      .select()
      .from(seriesTierFields)
      .where(
        and(
          eq(seriesTierFields.seriesId, seriesId),
          eq(seriesTierFields.tierId, tierId),
        ),
      );
  }

  it("adds a field with a slugified label to the series' own list for a tier", async () => {
    const { seriesId, tierId } = await insertSeriesWithTier();

    const result = await action(
      makeArgs({
        seriesId,
        request: makePostRequest({
          _action: "addSeriesTierField",
          tierId: String(tierId),
          label: "Set Length",
          description: "In minutes",
          fieldType: "text",
          role: "",
          required: "false",
        }),
      }),
    );

    expect(result).toStrictEqual({ ok: true });
    const fields = await findFields(seriesId, tierId);
    expect(fields).toMatchObject([
      {
        slug: "set-length",
        label: "Set Length",
        description: "In minutes",
        role: null,
        required: false,
      },
    ]);
  });

  it("returns a validation error (not a 500) when label is missing", async () => {
    const { seriesId, tierId } = await insertSeriesWithTier();

    const result = (await action(
      makeArgs({
        seriesId,
        request: makePostRequest({
          _action: "addSeriesTierField",
          tierId: String(tierId),
          label: "",
          description: "",
          fieldType: "text",
          role: "",
          required: "true",
        }),
      }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    )) as any;

    expect(result.addFieldFormState).toBeDefined();
    expect(result.addFieldFormState.errors.length).toBeGreaterThan(0);
    expect(await findFields(seriesId, tierId)).toHaveLength(0);
  });

  // tierId comes from the client, so a tier from some unrelated category
  // must not be writable through this series' page.
  it("rejects a tier that belongs to another category", async () => {
    const { seriesId } = await insertSeriesWithTier();
    const [otherCategory] = await db
      .insert(eventCategories)
      .values({ name: "Workshop", slug: "workshop" })
      .returning({ id: eventCategories.id });
    const [foreignTier] = await db
      .insert(registrationTiers)
      .values({
        categoryId: otherCategory.id,
        name: "Attendee",
        slug: "attendee",
        sortOrder: 1,
      })
      .returning({ id: registrationTiers.id });

    const result = await action(
      makeArgs({
        seriesId,
        request: makePostRequest({
          _action: "addSeriesTierField",
          tierId: String(foreignTier.id),
          label: "Set Length",
          description: "",
          fieldType: "text",
          role: "",
          required: "false",
        }),
      }),
    );

    expect(result).toStrictEqual({
      error: "That registration tier isn't part of this series",
    });
    expect(await findFields(seriesId, foreignTier.id)).toHaveLength(0);
  });

  it("deletes a field by id", async () => {
    const { seriesId, tierId } = await insertSeriesWithTier();
    await db.insert(seriesTierFields).values({
      seriesId,
      tierId,
      slug: "setLength",
      sortOrder: 2,
      label: "Set Length",
    });
    const [field] = await findFields(seriesId, tierId);

    const result = await action(
      makeArgs({
        seriesId,
        request: makePostRequest({
          _action: "deleteSeriesTierField",
          id: String(field.id),
        }),
      }),
    );

    expect(result).toStrictEqual({ ok: true });
    expect(await findFields(seriesId, tierId)).toHaveLength(0);
  });
});

describe("showcase-detail action — unknown _action", () => {
  it("throws a 400 response", async () => {
    const seriesId = await insertSeries();

    await expect(
      action(
        makeArgs({
          seriesId,
          request: makePostRequest({ _action: "notARealAction" }),
        }),
      ),
    ).rejects.toMatchObject({ status: 400 });
  });
});

// ── action: invalid seriesId ──────────────────────────────────────────────────

describe("showcase-detail action — invalid seriesId", () => {
  it("throws 404 when seriesId is not a valid number", async () => {
    await expect(
      action(
        makeArgs({
          seriesId: "not-a-number",
          request: makePostRequest({
            _action: "cancelEvent",
            originalDate: "2025-06-14",
          }),
        }),
      ),
    ).rejects.toMatchObject({ status: 404 });
  });
});
