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
import { loader, action } from "~/routes/showcases";
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";
import { getUpcomingDates } from "~/lib/events/schedule";
import { userContext } from "~/lib/auth-context";
import type { sendFormSubmissionEmail } from "~/lib/form-submissions.server";

// ── module mocks ──────────────────────────────────────────────────────────────

vi.mock("react-router", () => ({
  redirect: (url: string) =>
    new Response(null, { status: 302, headers: { Location: url } }),
  Form: () => null,
  Link: () => null,
  useActionData: () => null,
  // auth-context.ts calls this at module load time to mint userContext /
  // sessionContext keys — a plain object is all a test needs it to be.
  createContext: () => ({}),
}));

const { mockSendFormSubmissionEmail } = vi.hoisted(() => ({
  mockSendFormSubmissionEmail: vi
    .fn<typeof sendFormSubmissionEmail>()
    .mockResolvedValue(undefined),
}));

vi.mock("~/lib/form-submissions.server", () => ({
  sendFormSubmissionEmail: mockSendFormSubmissionEmail,
}));

// ── imports after mocks ───────────────────────────────────────────────────────

import { and, eq } from "drizzle-orm";
import {
  eventSeries,
  eventCategories,
  registrationTiers,
  registrationRequests,
  events,
  user,
} from "~/lib/db/schema";
import { eventTimes } from "~/test/events";
import { eventLocalSchedule } from "~/lib/events/eventTime";

// ── test database lifecycle ───────────────────────────────────────────────────

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(() => {
  mockSendFormSubmissionEmail.mockClear();
});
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

// The loader/action read the current user from context (set by
// authMiddleware in production); tests stand in a logged-in user matching
// the "u1" row insertSeriesWithCategory() creates for foreign-key purposes.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makeArgs(request: Request): any {
  const context = new Map();
  context.set(readDbContext, db);
  context.set(userContext, { id: "u1" });
  return { request, params: {}, context };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makeLoaderArgs(request: Request, userId: string | null = null): any {
  const context = new Map();
  context.set(readDbContext, db);
  if (userId) context.set(userContext, { id: userId });
  return { request, params: {}, context };
}

function makePostRequest(fields: Record<string, string>): Request {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    formData.set(key, value);
  }
  return new Request("http://localhost/showcases", {
    method: "POST",
    body: formData,
  });
}

async function ensureShowcaseCategory() {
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

async function insertSeries(
  name = "Test Venue",
  rrule: string | null = "FREQ=MONTHLY;BYDAY=2SA",
) {
  const categoryId = await ensureShowcaseCategory();
  const [series] = await db
    .insert(eventSeries)
    .values({
      name,
      ...recurrenceColumnsFor(rrule),
      categoryId,
      startTime: "19:00:00",
      endTime: "21:00:00",
    })
    .returning({ id: eventSeries.id });
  return series.id;
}

async function insertSeriesWithCategory(
  name = "Test Venue",
  rrule: string | null = "FREQ=MONTHLY;BYDAY=2SA",
) {
  // Ensure the mock user exists (auth mock returns id "u1")
  await db
    .insert(user)
    .values({
      id: "u1",
      name: "Test User",
      email: "test@example.com",
      emailVerified: false,
    })
    .onConflictDoNothing();

  const categoryId = await ensureShowcaseCategory();
  await db
    .insert(registrationTiers)
    .values({
      categoryId,
      name: "Performer",
      slug: "performer",
      requiresApproval: true,
      isPublic: true,
      sortOrder: 0,
    })
    .onConflictDoNothing();
  const performerTier = await db.query.registrationTiers.findFirst({
    where: and(
      eq(registrationTiers.categoryId, categoryId),
      eq(registrationTiers.slug, "performer"),
    ),
  });
  const [series] = await db
    .insert(eventSeries)
    .values({
      name,
      ...recurrenceColumnsFor(rrule),
      categoryId,
      startTime: "19:00:00",
      endTime: "21:00:00",
    })
    .returning({ id: eventSeries.id });
  return { seriesId: series.id, performerTierId: performerTier!.id };
}

// Second Saturday of June 2099 — a valid occurrence of FREQ=MONTHLY;BYDAY=2SA
const VALID_RRULE_DATE = "2099-06-13";

// A genuinely future occurrence, for loader tests that filter to upcoming
// dates by the real clock (unlike VALID_RRULE_DATE, which only needs to be
// a valid occurrence; far enough out that the past-event guard never trips).
const [FUTURE_RRULE_DATE] = getUpcomingDates("FREQ=MONTHLY;BYDAY=2SA", 1);

const validFields = {
  artistName: "The Band",
  email: "band@example.com",
};

// The public request form only ever offers dates an admin has already
// created an event for, so action tests need a materialized event row to
// submit its id.
async function insertEvent(seriesId: number, originalDate: string) {
  const [event] = await db
    .insert(events)
    .values({
      seriesId,
      originalDate,
      ...eventTimes({
        date: originalDate,
        startTime: "19:00:00",
        endTime: "21:00:00",
      }),
      status: "scheduled",
      // Defaults to public rather than relying on the events table's own
      // default (hidden, #296 follow-up) — this file's tests are about the
      // public showcases listing.
      isPublic: true,
    })
    .returning();
  return event;
}

// ── loader ────────────────────────────────────────────────────────────────────

describe("showcases loader", () => {
  it("returns series that have upcoming dates", async () => {
    const seriesId = await insertSeries("Couth Buzzard");

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = assertLoaderData(
      await loader({
        request: new Request("http://localhost/showcases"),
        params: {},
        context: new Map([[readDbContext, db]]),
      } as any),
    );

    expect(result.showcaseSeriesData).toHaveLength(1);
    expect(result.showcaseSeriesData[0].id).toBe(seriesId);
    expect(result.showcaseSeriesData[0].name).toBe("Couth Buzzard");
  });

  it("shows the effective date for a rescheduled event, but keeps the original date as the submission value", async () => {
    const seriesId = await insertSeries("Couth Buzzard");
    await db.insert(events).values({
      seriesId,
      originalDate: FUTURE_RRULE_DATE,
      ...eventTimes({
        date: "2099-12-25",
        startTime: "19:00:00",
        endTime: "21:00:00",
      }),
      status: "rescheduled",
      isPublic: true,
    });

    const result = assertLoaderData(
      await loader({
        request: new Request("http://localhost/showcases"),
        params: {},
        context: new Map([[readDbContext, db]]),
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      } as any),
    );

    const upcoming = result.showcaseSeriesData[0].upcomingDates.find(
      (d) => d.originalDate === FUTURE_RRULE_DATE,
    );
    expect(upcoming).toBeDefined();
    expect(upcoming?.date).toBe("2099-12-25");
  });

  it("excludes a cancelled event's date from the upcoming dates list", async () => {
    const seriesId = await insertSeries("Couth Buzzard");
    await db.insert(events).values({
      seriesId,
      originalDate: FUTURE_RRULE_DATE,
      ...eventTimes({
        date: FUTURE_RRULE_DATE,
        startTime: "19:00:00",
        endTime: "21:00:00",
      }),
      status: "cancelled",
    });

    const result = assertLoaderData(
      await loader({
        request: new Request("http://localhost/showcases"),
        params: {},
        context: new Map([[readDbContext, db]]),
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      } as any),
    );

    const upcoming = result.showcaseSeriesData[0].upcomingDates.find(
      (d) => d.originalDate === FUTURE_RRULE_DATE,
    );
    expect(upcoming).toBeUndefined();
  });

  it("excludes series whose category isn't Showcase", async () => {
    const [otherCategory] = await db
      .insert(eventCategories)
      .values({ name: "Open Mic", slug: "open-mic" })
      .returning({ id: eventCategories.id });
    await db.insert(eventSeries).values({
      name: "Open Mic Night",
      ...recurrenceColumnsFor("FREQ=WEEKLY;BYDAY=TU"),
      categoryId: otherCategory.id,
      startTime: "19:00:00",
      endTime: "21:00:00",
    });

    const result = assertLoaderData(
      await loader({
        request: new Request("http://localhost/showcases"),
        params: {},
        context: new Map([[readDbContext, db]]),
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      } as any),
    );

    expect(result.showcaseSeriesData).toHaveLength(0);
  });

  it("excludes a series with isPublic: false", async () => {
    const categoryId = await ensureShowcaseCategory();
    await db.insert(eventSeries).values({
      name: "Private Venue",
      ...recurrenceColumnsFor("FREQ=MONTHLY;BYDAY=2SA"),
      categoryId,
      isPublic: false,
      startTime: "19:00:00",
      endTime: "21:00:00",
    });

    const result = assertLoaderData(
      await loader({
        request: new Request("http://localhost/showcases"),
        params: {},
        context: new Map([[readDbContext, db]]),
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      } as any),
    );

    expect(result.showcaseSeriesData).toHaveLength(0);
  });

  it("excludes series with no category at all", async () => {
    await db.insert(eventSeries).values({
      name: "Uncategorized Series",
      ...recurrenceColumnsFor("FREQ=WEEKLY;BYDAY=TU"),
      startTime: "19:00:00",
      endTime: "21:00:00",
    });

    const result = assertLoaderData(
      await loader({
        request: new Request("http://localhost/showcases"),
        params: {},
        context: new Map([[readDbContext, db]]),
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      } as any),
    );

    expect(result.showcaseSeriesData).toHaveLength(0);
  });

  it("excludes series with no rrule", async () => {
    await insertSeries("No Schedule", null);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = assertLoaderData(
      await loader({
        request: new Request("http://localhost/showcases"),
        params: {},
        context: new Map([[readDbContext, db]]),
      } as any),
    );

    expect(result.showcaseSeriesData).toHaveLength(0);
  });

  it("excludes series whose UNTIL date has passed", async () => {
    await insertSeries(
      "Ended Series",
      "FREQ=MONTHLY;BYDAY=2SA;UNTIL=20200101T000000Z",
    );

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = assertLoaderData(
      await loader({
        request: new Request("http://localhost/showcases"),
        params: {},
        context: new Map([[readDbContext, db]]),
      } as any),
    );

    expect(result.showcaseSeriesData).toHaveLength(0);
  });

  it("returns userId as null when logged out", async () => {
    const result = assertLoaderData(
      await loader(makeLoaderArgs(new Request("http://localhost/showcases"))),
    );
    expect(result.userId).toBeNull();
  });

  it("returns the current user's id when logged in", async () => {
    const result = assertLoaderData(
      await loader(
        makeLoaderArgs(new Request("http://localhost/showcases"), "u1"),
      ),
    );

    expect(result.userId).toBe("u1");
  });
});

// ── action: validation ────────────────────────────────────────────────────────

describe("showcases action — validation", () => {
  it("returns formState error when artistName is missing", async () => {
    const seriesId = await insertSeries();
    const event = await insertEvent(seriesId, VALID_RRULE_DATE);
    const result = (await action(
      makeArgs(
        makePostRequest({
          email: "band@example.com",
          eventId: String(event.id),
        }),
      ),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    )) as any;

    expect(result.formState).toBeDefined();
    expect(result.formState.errors.length).toBeGreaterThan(0);
  });

  it("returns formState error when email is missing", async () => {
    const seriesId = await insertSeries();
    const event = await insertEvent(seriesId, VALID_RRULE_DATE);
    const result = (await action(
      makeArgs(
        makePostRequest({
          artistName: "The Band",
          eventId: String(event.id),
        }),
      ),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    )) as any;

    expect(result.formState).toBeDefined();
    expect(result.formState.errors.length).toBeGreaterThan(0);
  });

  it("returns formState error when eventId is missing", async () => {
    const result = (await action(
      makeArgs(
        makePostRequest({
          artistName: "The Band",
          email: "band@example.com",
        }),
      ),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    )) as any;

    expect(result.formState).toBeDefined();
    expect(result.formState.errors).toContain("Please choose a valid event.");
  });

  it("returns formState error when eventId does not match any event", async () => {
    const result = (await action(
      makeArgs(makePostRequest({ ...validFields, eventId: "9999" })),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    )) as any;

    expect(result.formState).toBeDefined();
    expect(result.formState.errors).toContain("Please choose a valid event.");
  });
});

// ── action: auth ──────────────────────────────────────────────────────────────

describe("showcases action — auth", () => {
  it("redirects to login when logged out", async () => {
    const context = new Map();

    const result = await action({
      request: makePostRequest({ ...validFields, eventId: "1" }),
      params: {},
      context,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    expect(result).toBeInstanceOf(Response);
    expect((result as Response).status).toBe(302);
    expect((result as Response).headers.get("Location")).toBe(
      `/login?redirect=${encodeURIComponent("/showcases")}`,
    );
  });
});

// ── action: success ───────────────────────────────────────────────────────────

describe("showcases action — success", () => {
  it("redirects to the success page on valid submission", async () => {
    const { seriesId, performerTierId } =
      await insertSeriesWithCategory("Couth Buzzard");
    const event = await insertEvent(seriesId, VALID_RRULE_DATE);

    const result = await action(
      makeArgs(
        makePostRequest({
          artistName: "The Band",
          contactName: "Jane",
          email: "band@example.com",
          artistURL: "https://theband.com",
          eventId: String(event.id),
          anythingElse: "Please and thank you",
          tierId: String(performerTierId),
        }),
      ),
    );

    expect(result).toBeInstanceOf(Response);
    expect((result as Response).headers.get("Location")).toBe(
      "/showcase-request-submitted",
    );
  });

  it("registers against the actual event when the requested date has been rescheduled", async () => {
    const { seriesId, performerTierId } =
      await insertSeriesWithCategory("Couth Buzzard");
    const [rescheduledEvent] = await db
      .insert(events)
      .values({
        seriesId,
        originalDate: VALID_RRULE_DATE,
        ...eventTimes({
          date: "2099-06-20",
          startTime: "19:00:00",
          endTime: "21:00:00",
        }),
        status: "rescheduled",
      })
      .returning();

    const result = await action(
      makeArgs(
        makePostRequest({
          ...validFields,
          eventId: String(rescheduledEvent.id),
          tierId: String(performerTierId),
        }),
      ),
    );

    expect(result).toBeInstanceOf(Response);
    expect((result as Response).headers.get("Location")).toBe(
      "/showcase-request-submitted",
    );

    const requests = await db
      .select()
      .from(registrationRequests)
      .where(eq(registrationRequests.eventId, rescheduledEvent.id));
    expect(requests).toHaveLength(1);

    const eventRows = await db
      .select()
      .from(events)
      .where(eq(events.seriesId, seriesId));
    expect(eventRows).toHaveLength(1);
    expect(eventRows[0].status).toBe("rescheduled");
    expect(eventLocalSchedule(eventRows[0]).date).toBe("2099-06-20");
  });
});
