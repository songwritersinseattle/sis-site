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
import { loader, action } from "~/routes/events/detail";
import {
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  stubDbTransactions,
  db,
} from "~/test/db";
import type { sendFormSubmissionEmail } from "~/lib/form-submissions.server";
import type {
  sendRsvpConfirmation,
  sendRsvpCancellation,
  sendWaitlistPromotion,
  sendWaitlistNotice,
  sendHostRsvpNotification,
  sendHostCancellationNotification,
  sendHostWaitlistPromotionNotification,
  sendHostApplicationSubmittedNotification,
  sendApplicationWithdrawalConfirmation,
  sendHostApplicationWithdrawnNotification,
  sendHostCommentNotification,
  sendEventCommentNotification,
  sendCommentReplyNotification,
  sendReportedNotification,
} from "~/lib/events/emails.server";

// ── module mocks ──────────────────────────────────────────────────────────────

vi.mock("react-router", () => ({
  redirect: (url: string) =>
    new Response(null, { status: 302, headers: { Location: url } }),
  Link: () => null,
  useActionData: () => null,
  useSubmit: () => () => {},
  // auth-context.ts calls this at module load time to mint userContext /
  // sessionContext keys — a plain object is all a test needs it to be.
  createContext: () => ({}),
}));

const {
  mockSendFormSubmissionEmail,
  mockSendRsvpConfirmation,
  mockSendRsvpCancellation,
  mockSendWaitlistPromotion,
  mockSendWaitlistNotice,
  mockSendHostRsvpNotification,
  mockSendHostCancellationNotification,
  mockSendHostWaitlistPromotionNotification,
  mockSendHostApplicationSubmittedNotification,
  mockSendApplicationWithdrawalConfirmation,
  mockSendHostApplicationWithdrawnNotification,
  mockSendHostCommentNotification,
  mockSendEventCommentNotification,
  mockSendCommentReplyNotification,
  mockSendReportedNotification,
  mockPaymentIntentsCreate,
  mockPaymentIntentsCancel,
  mockSetupIntentsCreate,
  mockCustomersCreate,
} = vi.hoisted(() => ({
  mockSendFormSubmissionEmail: vi
    .fn<typeof sendFormSubmissionEmail>()
    .mockResolvedValue(undefined),
  mockSendRsvpConfirmation: vi
    .fn<typeof sendRsvpConfirmation>()
    .mockResolvedValue(undefined),
  mockSendRsvpCancellation: vi
    .fn<typeof sendRsvpCancellation>()
    .mockResolvedValue(undefined),
  mockSendWaitlistPromotion: vi
    .fn<typeof sendWaitlistPromotion>()
    .mockResolvedValue(undefined),
  mockSendWaitlistNotice: vi
    .fn<typeof sendWaitlistNotice>()
    .mockResolvedValue(undefined),
  mockSendHostRsvpNotification: vi
    .fn<typeof sendHostRsvpNotification>()
    .mockResolvedValue(undefined),
  mockSendHostCancellationNotification: vi
    .fn<typeof sendHostCancellationNotification>()
    .mockResolvedValue(undefined),
  mockSendHostWaitlistPromotionNotification: vi
    .fn<typeof sendHostWaitlistPromotionNotification>()
    .mockResolvedValue(undefined),
  mockSendHostApplicationSubmittedNotification: vi
    .fn<typeof sendHostApplicationSubmittedNotification>()
    .mockResolvedValue(undefined),
  mockSendApplicationWithdrawalConfirmation: vi
    .fn<typeof sendApplicationWithdrawalConfirmation>()
    .mockResolvedValue(undefined),
  mockSendHostApplicationWithdrawnNotification: vi
    .fn<typeof sendHostApplicationWithdrawnNotification>()
    .mockResolvedValue(undefined),
  mockSendHostCommentNotification: vi
    .fn<typeof sendHostCommentNotification>()
    .mockResolvedValue(undefined),
  mockSendEventCommentNotification: vi
    .fn<typeof sendEventCommentNotification>()
    .mockResolvedValue(undefined),
  mockSendCommentReplyNotification: vi
    .fn<typeof sendCommentReplyNotification>()
    .mockResolvedValue(undefined),
  mockSendReportedNotification: vi
    .fn<typeof sendReportedNotification>()
    .mockResolvedValue(undefined),
  mockPaymentIntentsCreate:
    vi.fn<
      (params: {
        amount: number;
        currency: string;
      }) => Promise<{ id: string; client_secret: string }>
    >(),
  mockPaymentIntentsCancel:
    vi.fn<(paymentIntentId: string) => Promise<{ id: string }>>(),
  mockSetupIntentsCreate: vi
    .fn<() => Promise<{ id: string; client_secret: string }>>()
    .mockResolvedValue({ id: "seti_test", client_secret: "seti_test_secret" }),
  mockCustomersCreate: vi
    .fn<() => Promise<{ id: string }>>()
    .mockResolvedValue({ id: "cus_test" }),
}));

vi.mock("~/lib/form-submissions.server", () => ({
  sendFormSubmissionEmail: mockSendFormSubmissionEmail,
}));

vi.mock("~/lib/stripe.server", () => ({
  getStripeClient: () => ({
    paymentIntents: {
      create: mockPaymentIntentsCreate,
      cancel: mockPaymentIntentsCancel,
    },
    setupIntents: { create: mockSetupIntentsCreate },
    customers: { create: mockCustomersCreate },
  }),
}));

vi.mock("~/lib/events/emails.server", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/lib/events/emails.server")>();
  return {
    ...actual,
    sendRsvpConfirmation: mockSendRsvpConfirmation,
    sendRsvpCancellation: mockSendRsvpCancellation,
    sendWaitlistPromotion: mockSendWaitlistPromotion,
    sendWaitlistNotice: mockSendWaitlistNotice,
    sendHostRsvpNotification: mockSendHostRsvpNotification,
    sendHostCancellationNotification: mockSendHostCancellationNotification,
    sendHostWaitlistPromotionNotification:
      mockSendHostWaitlistPromotionNotification,
    sendHostApplicationSubmittedNotification:
      mockSendHostApplicationSubmittedNotification,
    sendApplicationWithdrawalConfirmation:
      mockSendApplicationWithdrawalConfirmation,
    sendHostApplicationWithdrawnNotification:
      mockSendHostApplicationWithdrawnNotification,
    sendHostCommentNotification: mockSendHostCommentNotification,
    sendEventCommentNotification: mockSendEventCommentNotification,
    sendCommentReplyNotification: mockSendCommentReplyNotification,
    sendReportedNotification: mockSendReportedNotification,
  };
});

// ── imports after mocks ───────────────────────────────────────────────────────

import { and, eq } from "drizzle-orm";
import { userContext } from "~/lib/auth-context";
import {
  capabilityGrants,
  eventCategories,
  eventComments,
  reports,
  eventHosts,
  eventSeries,
  eventTierFields,
  eventTierSettings,
  payments,
  events,
  registrationRequests,
  registrationTiers,
  registrations,
  seriesTierDefaults,
  user,
  userRoles,
} from "~/lib/db/schema";
import { setEnabledNotificationTypes } from "~/lib/notifications.server";
import { sendWaitlistPromotionNotificationJob } from "~/jobs/sendWaitlistPromotionNotification";
import { runJobInline } from "~/test/runJobInline";
import { eventTimes } from "~/test/events";

runJobInline(sendWaitlistPromotionNotificationJob);

// ── test database lifecycle ───────────────────────────────────────────────────

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);

// The current user is normally set in context by authMiddleware (tested
// separately in auth-middleware.test.ts). Tests here stand in a logged-in
// "u1" by default and set this to null to simulate a logged-out request.
let currentUserId: string | null = "u1";
// Roles for the standing-in currentUser context object — plain [] by
// default (no admin permissions); moderation-gated action tests set this to
// ["superadmin"] to exercise the canManageUsers-gated branches.
let currentUserRoles: string[] = [];

beforeEach(() => {
  currentUserRoles = [];
  mockSendFormSubmissionEmail.mockClear();
  mockSendRsvpConfirmation.mockClear();
  mockSendRsvpCancellation.mockClear();
  mockSendWaitlistPromotion.mockClear();
  mockSendHostRsvpNotification.mockClear();
  mockSendHostCancellationNotification.mockClear();
  mockSendHostWaitlistPromotionNotification.mockClear();
  mockSendHostApplicationSubmittedNotification.mockClear();
  mockSendApplicationWithdrawalConfirmation.mockClear();
  mockSendHostApplicationWithdrawnNotification.mockClear();
  mockSendHostCommentNotification.mockClear();
  mockSendEventCommentNotification.mockClear();
  mockSendCommentReplyNotification.mockClear();
  mockSendReportedNotification.mockClear();
  mockPaymentIntentsCreate.mockReset();
  mockPaymentIntentsCreate.mockResolvedValue({
    id: "pi_test",
    client_secret: "pi_test_secret",
  });
  mockPaymentIntentsCancel.mockReset();
  mockPaymentIntentsCancel.mockResolvedValue({ id: "pi_test" });
  mockSetupIntentsCreate.mockReset();
  mockSetupIntentsCreate.mockResolvedValue({
    id: "seti_test",
    client_secret: "seti_test_secret",
  });
  mockCustomersCreate.mockReset();
  mockCustomersCreate.mockResolvedValue({ id: "cus_test" });
  currentUserId = "u1";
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

function makeContext() {
  const context = new Map();
  context.set(readDbContext, db);
  context.set(
    userContext,
    currentUserId ? { id: currentUserId, roles: currentUserRoles } : null,
  );
  return context;
}

function makeLoaderArgs(eventId: number) {
  return {
    request: new Request(`http://localhost/events/${eventId}`),
    params: { eventId: String(eventId) },
    context: makeContext(),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

async function loadOrThrow(eventId: number) {
  return assertLoaderData(await loader(makeLoaderArgs(eventId)));
}

function makeActionArgs(request: Request, eventId = 1) {
  return {
    request,
    params: { eventId: String(eventId) },
    context: makeContext(),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

function makePostRequest(fields: Record<string, string>, eventId = 1): Request {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    formData.set(key, value);
  }
  // The apply form always submits the event it's rendered for.
  if (!formData.has("eventId")) formData.set("eventId", String(eventId));
  return new Request(`http://localhost/events/${eventId}`, {
    method: "POST",
    body: formData,
  });
}

async function insertCategory(name: string, slug: string) {
  const [cat] = await db
    .insert(eventCategories)
    .values({ name, slug })
    .onConflictDoUpdate({ target: eventCategories.slug, set: { name } })
    .returning({ id: eventCategories.id });
  return cat.id;
}

async function insertShowcaseCategory() {
  return insertCategory("Showcase", "showcase");
}

async function insertSeries(
  categoryId: number,
  name = "Couth Buzzard",
  opts: { slug?: string; isPublic?: boolean } = {},
) {
  const [series] = await db
    .insert(eventSeries)
    .values({
      name,
      slug: opts.slug ?? null,
      isPublic: opts.isPublic ?? true,
      ...recurrenceColumnsFor("FREQ=MONTHLY;BYDAY=2SA"),
      categoryId,
      startTime: "19:00:00",
      endTime: "21:00:00",
    })
    .returning({ id: eventSeries.id });
  return series.id;
}

async function insertShowcaseSeries(name = "Couth Buzzard") {
  const categoryId = await insertShowcaseCategory();
  return insertSeries(categoryId, name);
}

async function ensureMockUser() {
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

async function insertUser(id: string) {
  await db
    .insert(user)
    .values({
      id,
      name: id,
      email: `${id}@example.com`,
      emailVerified: false,
    })
    .onConflictDoNothing();
}

async function insertEventHost(
  eventId: number,
  userId: string,
  opts: { notifyOnHostActivity?: boolean } = {},
) {
  await db
    .insert(user)
    .values({
      id: userId,
      name: userId,
      email: `${userId}@example.com`,
      emailVerified: false,
    })
    .onConflictDoNothing();
  await db.insert(eventHosts).values({ eventId, userId });
  if (opts.notifyOnHostActivity === false) {
    await setEnabledNotificationTypes(userId, []);
  }
}

async function insertPerformerTier(seriesId: number) {
  const series = await db.query.eventSeries.findFirst({
    where: eq(eventSeries.id, seriesId),
  });
  const [tier] = await db
    .insert(registrationTiers)
    .values({
      categoryId: series!.categoryId!,
      name: "Performer",
      slug: "performer",
      requiresApproval: true,
      isPublic: true,
      sortOrder: 0,
    })
    .onConflictDoNothing()
    .returning();
  await ensureMockUser();
  return tier;
}

async function insertApprovalTier(
  seriesId: number,
  opts: { slug?: string; name?: string; sortOrder?: number } = {},
) {
  const series = await db.query.eventSeries.findFirst({
    where: eq(eventSeries.id, seriesId),
  });
  const [tier] = await db
    .insert(registrationTiers)
    .values({
      categoryId: series!.categoryId!,
      name: opts.name ?? "Headliner",
      slug: opts.slug ?? "headliner",
      requiresApproval: true,
      isPublic: true,
      sortOrder: opts.sortOrder ?? 1,
    })
    .onConflictDoNothing()
    .returning();
  await ensureMockUser();
  return tier;
}

async function insertAttendeeTier(seriesId: number) {
  const series = await db.query.eventSeries.findFirst({
    where: eq(eventSeries.id, seriesId),
  });
  const [tier] = await db
    .insert(registrationTiers)
    .values({
      categoryId: series!.categoryId!,
      name: "Attendee",
      slug: "attendee",
      requiresApproval: false,
      isPublic: true,
      sortOrder: 1,
    })
    .onConflictDoNothing()
    .returning();
  await ensureMockUser();
  return tier;
}

async function insertEvent(
  seriesId: number,
  originalDate = "2099-06-13",
  opts: {
    status?: "scheduled" | "cancelled" | "rescheduled";
    registrationOpen?: boolean;
    commentsEnabled?: boolean;
    isPublic?: boolean;
  } = {},
) {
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
      status: opts.status ?? "scheduled",
      ...(opts.registrationOpen !== undefined && {
        registrationOpen: opts.registrationOpen,
      }),
      ...(opts.commentsEnabled !== undefined && {
        commentsEnabled: opts.commentsEnabled,
      }),
      // Most of this file's tests are about a normally-visible event's own
      // detail page, so this fixture defaults to public unless a test is
      // specifically exercising the hidden case — rather than relying on
      // the events table's own default, which is hidden (#296 follow-up).
      isPublic: opts.isPublic ?? true,
    })
    .returning();
  return event;
}

// This event's own copy of a tier's fields (#178) — what the app actually
// reads at RSVP/apply time now, so a fixture that wants a tier's questions
// to show up for a specific event has to seed this instead of (or as well
// as) registrationTierFields.
async function insertEventTierFields(
  eventId: number,
  tierId: number,
  fields: {
    slug: string;
    label: string;
    role?: "name" | "email" | "url" | null;
    required?: boolean;
    fieldType?: "text" | "textarea";
  }[],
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

// ── loader ────────────────────────────────────────────────────────────────────

describe("events/detail loader", () => {
  it("404s for an unknown event id", async () => {
    await expect(loadOrThrow(999999)).rejects.toMatchObject({ status: 404 });
  });

  it("loads a non-showcase-category event with no registration UI configured", async () => {
    const categoryId = await insertCategory("Open Mic", "open-mic");
    const seriesId = await insertSeries(categoryId, "Open Mic Night");
    const event = await insertEvent(seriesId);

    const result = await loadOrThrow(event.id);

    expect(result.event.id).toBe(event.id);
    expect(result.series?.id).toBe(seriesId);
    expect(result.sections).toEqual([]);
  });

  it("returns the event and series", async () => {
    const seriesId = await insertShowcaseSeries();
    const event = await insertEvent(seriesId);

    const result = await loadOrThrow(event.id);

    expect(result.event.id).toBe(event.id);
    expect(result.series?.id).toBe(seriesId);
    expect(result.sections).toEqual([]);
  });

  it("falls back to the series' description when the event has none, but prefers the event's own", async () => {
    const seriesId = await insertShowcaseSeries();
    await db
      .update(eventSeries)
      .set({ description: "Series description" })
      .where(eq(eventSeries.id, seriesId));
    const event = await insertEvent(seriesId);

    expect((await loadOrThrow(event.id)).effective.description).toBe(
      "Series description",
    );

    await db
      .update(events)
      .set({ description: "Event description" })
      .where(eq(events.id, event.id));

    expect((await loadOrThrow(event.id)).effective.description).toBe(
      "Event description",
    );
  });

  it("returns a seriesLink when the series is public and has a slug", async () => {
    const categoryId = await insertShowcaseCategory();
    const seriesId = await insertSeries(categoryId, "C&P Coffee", {
      slug: "cp-coffee",
    });
    const event = await insertEvent(seriesId);

    const result = await loadOrThrow(event.id);

    expect(result.seriesLink).toEqual({
      slug: "cp-coffee",
      seriesName: "C&P Coffee",
      categoryName: "Showcase",
    });
  });

  it("omits the seriesLink when the series has no slug", async () => {
    const seriesId = await insertShowcaseSeries();
    const event = await insertEvent(seriesId);

    const result = await loadOrThrow(event.id);

    expect(result.seriesLink).toBeNull();
  });

  it("omits the seriesLink when the series is not public", async () => {
    const categoryId = await insertShowcaseCategory();
    const seriesId = await insertSeries(categoryId, "Private Series", {
      slug: "private-series",
      isPublic: false,
    });
    const event = await insertEvent(seriesId);

    const result = await loadOrThrow(event.id);

    expect(result.seriesLink).toBeNull();
  });

  it("returns an apply section when a performer tier is configured", async () => {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertPerformerTier(seriesId);
    const event = await insertEvent(seriesId);

    const result = await loadOrThrow(event.id);

    expect(result.sections).toEqual([
      {
        kind: "apply",
        tierId: tier.id,
        label: "Performer",
        fields: [],
        pendingRequest: null,
        confirmedRegistration: null,
        registrationOpen: true,
        price: null,
        hasPaymentMethod: false,
        isFull: false,
        isPotentiallyFull: false,
      },
    ]);
  });

  it("returns an apply section for a standalone event with no series", async () => {
    const [category] = await db
      .insert(eventCategories)
      .values({ name: "Open Mic", slug: "standalone-open-mic" })
      .returning({ id: eventCategories.id });
    const [tier] = await db
      .insert(registrationTiers)
      .values({
        categoryId: category.id,
        name: "Performer",
        slug: "performer",
        sortOrder: 0,
        requiresApproval: true,
        isPublic: true,
      })
      .returning();
    const [event] = await db
      .insert(events)
      .values({
        categoryId: category.id,
        originalDate: "2099-06-13",
        ...eventTimes({
          date: "2099-06-13",
          startTime: "19:00:00",
          endTime: "21:00:00",
        }),
        isPublic: true,
      })
      .returning();

    const result = await loadOrThrow(event.id);

    expect(result.sections).toEqual([
      {
        kind: "apply",
        tierId: tier.id,
        label: "Performer",
        fields: [],
        pendingRequest: null,
        confirmedRegistration: null,
        registrationOpen: true,
        price: null,
        hasPaymentMethod: false,
        isFull: false,
        isPotentiallyFull: false,
      },
    ]);
  });

  it("marks the apply section closed when the event has registration closed", async () => {
    const seriesId = await insertShowcaseSeries();
    await insertPerformerTier(seriesId);
    const event = await insertEvent(seriesId, "2099-06-13", {
      registrationOpen: false,
    });

    const result = await loadOrThrow(event.id);

    expect(result.sections).toEqual([
      expect.objectContaining({ kind: "apply", registrationOpen: false }),
    ]);
  });

  it("attaches the user's pending performer application to the apply section", async () => {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertPerformerTier(seriesId);
    const event = await insertEvent(seriesId);
    await insertEventTierFields(event.id, tier.id, [
      { slug: "artistName", label: "Artist Name", role: "name" },
      { slug: "email", label: "Email", role: "email" },
    ]);
    await ensureMockUser();
    const [req] = await db
      .insert(registrationRequests)
      .values({
        eventId: event.id,
        tierId: tier.id,
        userId: "u1",
        status: "pending",
        additionalInfo: {
          answers: { artistName: "The Band", email: "band@example.com" },
          preferredDate: event.originalDate,
        },
      })
      .returning();

    const result = await loadOrThrow(event.id);

    expect(result.sections).toEqual([
      {
        kind: "apply",
        tierId: tier.id,
        label: "Performer",
        fields: expect.any(Array),
        pendingRequest: expect.objectContaining({
          id: req.id,
          status: "pending",
          name: "The Band",
          email: "band@example.com",
        }),
        confirmedRegistration: null,
        registrationOpen: true,
        price: null,
        hasPaymentMethod: false,
        isFull: false,
        isPotentiallyFull: false,
      },
    ]);
  });

  it("does not attach a pending application when the user is logged out", async () => {
    currentUserId = null;
    const seriesId = await insertShowcaseSeries();
    const tier = await insertPerformerTier(seriesId);
    const event = await insertEvent(seriesId);
    await db.insert(registrationRequests).values({
      eventId: event.id,
      tierId: tier.id,
      userId: "u1",
      status: "pending",
      additionalInfo: {
        answers: { artistName: "The Band", email: "band@example.com" },
      },
    });

    const result = await loadOrThrow(event.id);

    expect(result.sections).toEqual([
      {
        kind: "apply",
        tierId: tier.id,
        label: "Performer",
        fields: [],
        pendingRequest: null,
        confirmedRegistration: null,
        registrationOpen: true,
        price: null,
        hasPaymentMethod: false,
        isFull: false,
        isPotentiallyFull: false,
      },
    ]);
  });

  it("marks the apply section confirmedRegistration once the applicant has been accepted onto the roster", async () => {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertPerformerTier(seriesId);
    const event = await insertEvent(seriesId);
    await ensureMockUser();
    const [req] = await db
      .insert(registrationRequests)
      .values({
        eventId: event.id,
        tierId: tier.id,
        userId: "u1",
        status: "accepted",
        additionalInfo: {
          answers: { artistName: "The Band", email: "band@example.com" },
          preferredDate: event.originalDate,
        },
      })
      .returning();
    await db.insert(registrations).values({
      eventId: event.id,
      tierId: tier.id,
      userId: "u1",
      requestId: req.id,
      status: "confirmed",
    });

    const result = await loadOrThrow(event.id);

    expect(result.sections).toEqual([
      {
        kind: "apply",
        tierId: tier.id,
        label: "Performer",
        fields: expect.any(Array),
        pendingRequest: null,
        confirmedRegistration: expect.objectContaining({
          id: expect.any(Number),
        }),
        registrationOpen: true,
        price: null,
        hasPaymentMethod: false,
        isFull: false,
        isPotentiallyFull: false,
      },
    ]);
  });

  it("returns an rsvp section when only an attendee tier is configured", async () => {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertAttendeeTier(seriesId);
    const event = await insertEvent(seriesId);

    const result = await loadOrThrow(event.id);

    expect(result.sections).toEqual([
      {
        kind: "rsvp",
        tierId: tier.id,
        label: "Attendee",
        count: 0,
        capacity: null,
        price: null,
        fields: [],
        userRegistration: null,
        resumeClientSecret: null,
        attendees: [],
        registrationOpen: true,
      },
    ]);
  });

  it("marks the rsvp section closed when the tier has been closed", async () => {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertAttendeeTier(seriesId);
    const event = await insertEvent(seriesId);
    await db
      .insert(eventTierSettings)
      .values({ eventId: event.id, tierId: tier.id, registrationOpen: false });

    const result = await loadOrThrow(event.id);

    expect(result.sections).toEqual([
      expect.objectContaining({ kind: "rsvp", registrationOpen: false }),
    ]);
  });

  it("prefers the active registration over a stale cancelled one for the same tier", async () => {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertAttendeeTier(seriesId);
    const event = await insertEvent(seriesId);
    await db.insert(registrations).values({
      eventId: event.id,
      tierId: tier.id,
      userId: "u1",
      status: "cancelled",
    });
    const [active] = await db
      .insert(registrations)
      .values({
        eventId: event.id,
        tierId: tier.id,
        userId: "u1",
        status: "confirmed",
      })
      .returning();

    const result = await loadOrThrow(event.id);

    expect(result.sections).toEqual([
      {
        kind: "rsvp",
        tierId: tier.id,
        label: "Attendee",
        count: 1,
        capacity: null,
        price: null,
        fields: [],
        userRegistration: {
          id: active.id,
          status: "confirmed",
          hasPaymentMethod: false,
          answers: {},
        },
        resumeClientSecret: null,
        attendees: [expect.objectContaining({ id: "u1", name: "Test User" })],
        registrationOpen: true,
      },
    ]);
  });

  // #174 — the RSVP section's database-driven fields and the viewer's own
  // raw answers (for RsvpButton's "edit RSVP" form), mirroring the "apply"
  // section's `fields`/`pendingRequest.rawAnswers`.
  it("returns the tier's fields and the viewer's raw answers on an rsvp section", async () => {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertAttendeeTier(seriesId);
    const event = await insertEvent(seriesId);
    await insertEventTierFields(event.id, tier.id, [
      { slug: "dietary", label: "Dietary restrictions", required: false },
    ]);
    await db.insert(registrations).values({
      eventId: event.id,
      tierId: tier.id,
      userId: "u1",
      status: "confirmed",
      additionalInfo: { answers: { dietary: "Vegan" } },
    });

    const result = await loadOrThrow(event.id);

    expect(result.sections).toEqual([
      expect.objectContaining({
        kind: "rsvp",
        fields: [expect.objectContaining({ slug: "dietary" })],
        userRegistration: expect.objectContaining({
          answers: { dietary: "Vegan" },
        }),
      }),
    ]);
  });

  it("returns both sections when both a performer and attendee tier are configured", async () => {
    const seriesId = await insertShowcaseSeries();
    await insertPerformerTier(seriesId);
    await insertAttendeeTier(seriesId);
    const event = await insertEvent(seriesId);

    const result = await loadOrThrow(event.id);

    expect(result.sections).toHaveLength(2);
    expect(result.sections.map((s) => s.kind).sort()).toEqual([
      "apply",
      "rsvp",
    ]);
  });

  it("returns an apply section for every approval-required tier, not just the performer one", async () => {
    const seriesId = await insertShowcaseSeries();
    const performerTier = await insertPerformerTier(seriesId);
    const headlinerTier = await insertApprovalTier(seriesId);
    const event = await insertEvent(seriesId);

    const result = await loadOrThrow(event.id);

    expect(result.sections).toHaveLength(2);
    expect(result.sections.every((s) => s.kind === "apply")).toBe(true);
    expect(result.sections.map((s) => s.tierId).sort()).toEqual(
      [performerTier.id, headlinerTier.id].sort(),
    );
  });

  it("lists confirmed attendees for a logged-in viewer, in registration order", async () => {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertAttendeeTier(seriesId);
    const event = await insertEvent(seriesId);
    await insertUser("u2");
    await db
      .insert(registrations)
      .values({ eventId: event.id, tierId: tier.id, userId: "u2" });
    await db
      .insert(registrations)
      .values({ eventId: event.id, tierId: tier.id, userId: "u1" });

    const result = await loadOrThrow(event.id);

    const section = result.sections.find((s) => s.kind === "rsvp");
    expect(section?.attendees).toEqual([
      expect.objectContaining({ id: "u2", name: "u2" }),
      expect.objectContaining({ id: "u1", name: "Test User" }),
    ]);
  });

  it("excludes waitlisted and cancelled registrants from the attendee list", async () => {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertAttendeeTier(seriesId);
    const event = await insertEvent(seriesId);
    await insertUser("u2");
    await insertUser("u3");
    await db.insert(registrations).values({
      eventId: event.id,
      tierId: tier.id,
      userId: "u2",
      status: "waitlisted",
    });
    await db.insert(registrations).values({
      eventId: event.id,
      tierId: tier.id,
      userId: "u3",
      status: "cancelled",
    });

    const result = await loadOrThrow(event.id);

    const section = result.sections.find((s) => s.kind === "rsvp");
    expect(section?.attendees).toEqual([]);
  });

  it("does not list attendees for a logged-out viewer", async () => {
    currentUserId = null;
    const seriesId = await insertShowcaseSeries();
    const tier = await insertAttendeeTier(seriesId);
    const event = await insertEvent(seriesId);
    await db
      .insert(registrations)
      .values({ eventId: event.id, tierId: tier.id, userId: "u1" });

    const result = await loadOrThrow(event.id);

    const section = result.sections.find((s) => s.kind === "rsvp");
    expect(section?.attendees).toEqual([]);
    // The count itself still comes through — the logged-out UI shows "N
    // going" plus a login link, rather than hiding the section entirely.
    expect(section?.count).toBe(1);
  });

  it("returns the event's comments in chronological order", async () => {
    const seriesId = await insertShowcaseSeries();
    const event = await insertEvent(seriesId);
    await ensureMockUser();
    const [first] = await db
      .insert(eventComments)
      .values({ eventId: event.id, userId: "u1", body: "First" })
      .returning();
    const [second] = await db
      .insert(eventComments)
      .values({ eventId: event.id, userId: "u1", body: "Second" })
      .returning();

    const result = await loadOrThrow(event.id);

    expect(result.comments.map((c) => c.id)).toEqual([first.id, second.id]);
  });

  it("returns only a count of visible comments to a logged-out viewer", async () => {
    currentUserId = null;
    const seriesId = await insertShowcaseSeries();
    const event = await insertEvent(seriesId);
    await ensureMockUser();
    await db.insert(eventComments).values([
      { eventId: event.id, userId: "u1", body: "First" },
      { eventId: event.id, userId: "u1", body: "Second" },
      {
        eventId: event.id,
        userId: "u1",
        body: "Spam",
        moderationStatus: "hidden",
      },
    ]);

    const result = await loadOrThrow(event.id);

    expect(result.comments).toEqual([]);
    expect(result.commentCount).toBe(2);
  });

  it("omits comment report summaries for a non-moderator", async () => {
    const seriesId = await insertShowcaseSeries();
    const event = await insertEvent(seriesId);
    await ensureMockUser();
    const [comment] = await db
      .insert(eventComments)
      .values({ eventId: event.id, userId: "u1", body: "Great show!" })
      .returning();
    await insertUser("reporter");
    await db.insert(reports).values({
      kind: "event_comment",
      eventCommentId: comment.id,
      reporterId: "reporter",
    });

    const result = await loadOrThrow(event.id);

    expect(result.isModerator).toBe(false);
    expect(result.commentReportSummaries).toBeNull();
  });

  it("includes comment report summaries for a moderator", async () => {
    const seriesId = await insertShowcaseSeries();
    const event = await insertEvent(seriesId);
    await ensureMockUser();
    currentUserRoles = ["superadmin"];
    const [comment] = await db
      .insert(eventComments)
      .values({ eventId: event.id, userId: "u1", body: "Great show!" })
      .returning();
    await insertUser("reporter");
    await db.insert(reports).values({
      kind: "event_comment",
      eventCommentId: comment.id,
      reporterId: "reporter",
      reason: "Spam",
    });

    const result = await loadOrThrow(event.id);

    expect(result.isModerator).toBe(true);
    expect(result.commentReportSummaries?.[comment.id]).toEqual({
      reportCount: 1,
      reasons: ["Spam"],
      authorBanned: false,
    });
  });
});

describe("events/detail loader — hidden events (#226)", () => {
  it("404s for a signed-out visitor", async () => {
    const seriesId = await insertShowcaseSeries();
    const event = await insertEvent(seriesId, "2099-06-13", {
      isPublic: false,
    });
    currentUserId = null;

    await expect(loadOrThrow(event.id)).rejects.toMatchObject({
      status: 404,
    });
  });

  it("404s for a signed-in member who can't manage the event", async () => {
    const seriesId = await insertShowcaseSeries();
    const event = await insertEvent(seriesId, "2099-06-13", {
      isPublic: false,
    });
    await ensureMockUser();

    await expect(loadOrThrow(event.id)).rejects.toMatchObject({
      status: 404,
    });
  });

  it("is visible to an admin who can manage showcases", async () => {
    const seriesId = await insertShowcaseSeries();
    const event = await insertEvent(seriesId, "2099-06-13", {
      isPublic: false,
    });
    await ensureMockUser();
    currentUserRoles = ["superadmin"];

    const result = await loadOrThrow(event.id);

    expect(result.event.id).toBe(event.id);
    expect(result.canManage).toBe(true);
  });

  it("is visible to the event's own host", async () => {
    const seriesId = await insertShowcaseSeries();
    const event = await insertEvent(seriesId, "2099-06-13", {
      isPublic: false,
    });
    await insertEventHost(event.id, "u1");

    const result = await loadOrThrow(event.id);

    expect(result.event.id).toBe(event.id);
    expect(result.canManage).toBe(true);
  });

  it("is visible to anyone when not hidden", async () => {
    const seriesId = await insertShowcaseSeries();
    const event = await insertEvent(seriesId, "2099-06-13", {
      isPublic: true,
    });
    currentUserId = null;

    const result = await loadOrThrow(event.id);

    expect(result.event.id).toBe(event.id);
  });
});

// ── action: apply-to-perform ───────────────────────────────────────────────────

describe("events/detail action — apply to perform", () => {
  it("redirects to login when not authenticated", async () => {
    currentUserId = null;
    const seriesId = await insertShowcaseSeries();
    const tier = await insertPerformerTier(seriesId);
    const event = await insertEvent(seriesId);

    const result = await action(
      makeActionArgs(
        makePostRequest(
          {
            artistName: "The Band",
            email: "band@example.com",
            tierId: String(tier.id),
          },
          event.id,
        ),
        event.id,
      ),
    );

    expect(result).toBeInstanceOf(Response);
    expect((result as Response).headers.get("Location")).toContain("/login");

    const requests = await db
      .select()
      .from(registrationRequests)
      .where(eq(registrationRequests.eventId, event.id));
    expect(requests).toHaveLength(0);
  });

  it("redirects to the success page on valid submission and records the request", async () => {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertPerformerTier(seriesId);
    const event = await insertEvent(seriesId);

    const result = await action(
      makeActionArgs(
        makePostRequest(
          {
            artistName: "The Band",
            email: "band@example.com",
            tierId: String(tier.id),
          },
          event.id,
        ),
        event.id,
      ),
    );

    expect(result).toBeInstanceOf(Response);
    expect((result as Response).headers.get("Location")).toBe(
      "/showcase-request-submitted",
    );

    const requests = await db
      .select()
      .from(registrationRequests)
      .where(eq(registrationRequests.eventId, event.id));
    expect(requests).toHaveLength(1);
  });

  // #175 — hosts previously had no way to learn about a new
  // approval-required application except by checking the admin page.
  it("notifies the event's hosts when a new application is submitted", async () => {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertPerformerTier(seriesId);
    const event = await insertEvent(seriesId);
    await insertEventTierFields(event.id, tier.id, [
      { slug: "artistName", label: "Artist Name", role: "name" },
      { slug: "email", label: "Email", role: "email" },
    ]);
    await insertEventHost(event.id, "host1");

    await action(
      makeActionArgs(
        makePostRequest(
          {
            answers: JSON.stringify({
              artistName: "The Band",
              email: "band@example.com",
            }),
            tierId: String(tier.id),
          },
          event.id,
        ),
        event.id,
      ),
    );

    expect(mockSendHostApplicationSubmittedNotification).toHaveBeenCalledTimes(
      1,
    );
    const [host, applicant, tierName] =
      mockSendHostApplicationSubmittedNotification.mock.calls[0];
    expect(host.email).toBe("host1@example.com");
    expect(applicant).toEqual({ name: "The Band", email: "band@example.com" });
    expect(tierName).toBe(tier.name);
  });

  it("doesn't notify a host who has opted out of application notifications", async () => {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertPerformerTier(seriesId);
    const event = await insertEvent(seriesId);
    await insertEventHost(event.id, "host1", { notifyOnHostActivity: false });

    await action(
      makeActionArgs(
        makePostRequest(
          {
            artistName: "The Band",
            email: "band@example.com",
            tierId: String(tier.id),
          },
          event.id,
        ),
        event.id,
      ),
    );

    expect(mockSendHostApplicationSubmittedNotification).not.toHaveBeenCalled();
  });

  // #186 — the submission-notification audience must follow the same
  // review-permission rules as the actual approve/reject gate (#181), not
  // just "whoever hosts the event".
  it("doesn't notify a plain host of a review-restricted category", async () => {
    const [category] = await db
      .insert(eventCategories)
      .values({
        name: "Showcase",
        slug: "showcase-restricted-submit",
        hostReviewDefault: "restricted",
      })
      .returning({ id: eventCategories.id });
    const seriesId = await insertSeries(category.id);
    const tier = await insertPerformerTier(seriesId);
    const event = await insertEvent(seriesId);
    await insertEventHost(event.id, "host1");

    await action(
      makeActionArgs(
        makePostRequest(
          {
            artistName: "The Band",
            email: "band@example.com",
            tierId: String(tier.id),
          },
          event.id,
        ),
        event.id,
      ),
    );

    expect(mockSendHostApplicationSubmittedNotification).not.toHaveBeenCalled();
  });

  it("notifies a non-host who holds an explicit review_applications grant on a restricted category", async () => {
    const [category] = await db
      .insert(eventCategories)
      .values({
        name: "Showcase",
        slug: "showcase-restricted-grant",
        hostReviewDefault: "restricted",
      })
      .returning({ id: eventCategories.id });
    const seriesId = await insertSeries(category.id);
    const tier = await insertPerformerTier(seriesId);
    const event = await insertEvent(seriesId);
    await insertUser("reviewer1");
    await db.insert(capabilityGrants).values({
      userId: "reviewer1",
      capability: "review_applications",
      scopeType: "event",
      scopeId: event.id,
    });

    await action(
      makeActionArgs(
        makePostRequest(
          {
            artistName: "The Band",
            email: "band@example.com",
            tierId: String(tier.id),
          },
          event.id,
        ),
        event.id,
      ),
    );

    expect(mockSendHostApplicationSubmittedNotification).toHaveBeenCalledTimes(
      1,
    );
    const [host] = mockSendHostApplicationSubmittedNotification.mock.calls[0];
    expect(host.email).toBe("reviewer1@example.com");
  });

  it("returns a formState error for a new application with no tierId", async () => {
    const seriesId = await insertShowcaseSeries();
    await insertPerformerTier(seriesId);
    const event = await insertEvent(seriesId);

    const result = (await action(
      makeActionArgs(
        makePostRequest(
          {
            artistName: "The Band",
            email: "band@example.com",
          },
          event.id,
        ),
        event.id,
      ),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    )) as any;

    expect(result.formState.errors).toContain(
      "Please choose a valid tier to apply to.",
    );
    const requests = await db
      .select()
      .from(registrationRequests)
      .where(eq(registrationRequests.eventId, event.id));
    expect(requests).toHaveLength(0);
  });

  it("returns a formState error when tierId doesn't belong to the series' category", async () => {
    const seriesId = await insertShowcaseSeries();
    await insertPerformerTier(seriesId);
    const otherCategoryId = await insertCategory("Other", "other-category");
    const otherSeriesId = await insertSeries(otherCategoryId, "Other Venue");
    const otherTier = await insertPerformerTier(otherSeriesId);
    const event = await insertEvent(seriesId);

    const result = (await action(
      makeActionArgs(
        makePostRequest(
          {
            artistName: "The Band",
            email: "band@example.com",
            tierId: String(otherTier.id),
          },
          event.id,
        ),
        event.id,
      ),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    )) as any;

    expect(result.formState.errors).toContain(
      "Please choose a valid tier to apply to.",
    );
  });

  it("applies to a standalone event's approval tier via eventId, with no series at all", async () => {
    await ensureMockUser();
    const [category] = await db
      .insert(eventCategories)
      .values({ name: "Open Mic", slug: "standalone-apply" })
      .returning({ id: eventCategories.id });
    const [tier] = await db
      .insert(registrationTiers)
      .values({
        categoryId: category.id,
        name: "Performer",
        slug: "performer",
        sortOrder: 0,
        requiresApproval: true,
        isPublic: true,
      })
      .returning();
    const [event] = await db
      .insert(events)
      .values({
        categoryId: category.id,
        originalDate: "2099-06-13",
        ...eventTimes({
          date: "2099-06-13",
          startTime: "19:00:00",
          endTime: "21:00:00",
        }),
        isPublic: true,
      })
      .returning();

    const result = await action(
      makeActionArgs(
        makePostRequest(
          {
            artistName: "The Band",
            email: "band@example.com",
            eventId: String(event.id),
            tierId: String(tier.id),
          },
          event.id,
        ),
        event.id,
      ),
    );

    expect(result).toBeInstanceOf(Response);
    expect((result as Response).headers.get("Location")).toBe(
      "/showcase-request-submitted",
    );

    const requests = await db
      .select()
      .from(registrationRequests)
      .where(eq(registrationRequests.eventId, event.id));
    expect(requests).toHaveLength(1);
    expect(requests[0].tierId).toBe(tier.id);
  });

  it("rejects an application for an event that has already happened", async () => {
    await ensureMockUser();
    const [category] = await db
      .insert(eventCategories)
      .values({ name: "Open Mic", slug: "past-apply" })
      .returning({ id: eventCategories.id });
    const [tier] = await db
      .insert(registrationTiers)
      .values({
        categoryId: category.id,
        name: "Performer",
        slug: "performer",
        sortOrder: 0,
        requiresApproval: true,
        isPublic: true,
      })
      .returning();
    const [event] = await db
      .insert(events)
      .values({
        categoryId: category.id,
        originalDate: "2020-06-13",
        ...eventTimes({
          date: "2020-06-13",
          startTime: "19:00:00",
          endTime: "21:00:00",
        }),
        isPublic: true,
      })
      .returning();

    const result = (await action(
      makeActionArgs(
        makePostRequest(
          {
            artistName: "The Band",
            email: "band@example.com",
            eventId: String(event.id),
            tierId: String(tier.id),
          },
          event.id,
        ),
        event.id,
      ),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    )) as any;

    expect(result.formState.errors).toEqual([
      "This event has already taken place.",
    ]);
    expect(await db.select().from(registrationRequests)).toHaveLength(0);
  });

  it("returns a formState error for an invalid submission", async () => {
    const seriesId = await insertShowcaseSeries();
    const event = await insertEvent(seriesId);

    const result = (await action(
      makeActionArgs(
        makePostRequest({ email: "band@example.com" }, event.id),
        event.id,
      ),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    )) as any;

    expect(result.formState).toBeDefined();
    expect(result.formState.errors.length).toBeGreaterThan(0);
  });

  it("updates the existing request instead of inserting a new one when editing", async () => {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertPerformerTier(seriesId);
    const event = await insertEvent(seriesId);
    await insertEventTierFields(event.id, tier.id, [
      { slug: "artistName", label: "Artist Name", role: "name" },
      { slug: "email", label: "Email", role: "email" },
    ]);
    const [existing] = await db
      .insert(registrationRequests)
      .values({
        eventId: event.id,
        tierId: tier.id,
        userId: "u1",
        status: "pending",
        additionalInfo: {
          answers: { artistName: "Old Name", email: "old@example.com" },
        },
      })
      .returning();

    const result = await action(
      makeActionArgs(
        makePostRequest(
          {
            requestId: String(existing.id),
            answers: JSON.stringify({
              artistName: "New Name",
              email: "new@example.com",
            }),
          },
          event.id,
        ),
        event.id,
      ),
    );

    expect(result).not.toBeInstanceOf(Response);
    expect(result).toEqual({ ok: true });

    const requests = await db
      .select()
      .from(registrationRequests)
      .where(eq(registrationRequests.eventId, event.id));
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      id: existing.id,
      status: "pending",
      additionalInfo: expect.objectContaining({
        answers: expect.objectContaining({
          artistName: "New Name",
          email: "new@example.com",
        }),
      }),
    });
  });

  it("blocks a new application when the event has registration closed", async () => {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertPerformerTier(seriesId);
    const event = await insertEvent(seriesId, "2099-06-13", {
      registrationOpen: false,
    });

    const result = (await action(
      makeActionArgs(
        makePostRequest(
          {
            artistName: "The Band",
            email: "band@example.com",
            tierId: String(tier.id),
          },
          event.id,
        ),
        event.id,
      ),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    )) as any;

    expect(result.formState.errors).toContain(
      "Registration is closed for this date.",
    );
    const requests = await db
      .select()
      .from(registrationRequests)
      .where(eq(registrationRequests.eventId, event.id));
    expect(requests).toHaveLength(0);
  });

  it("blocks a new application when the performer tier has been closed", async () => {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertPerformerTier(seriesId);
    const event = await insertEvent(seriesId);
    await db
      .insert(eventTierSettings)
      .values({ eventId: event.id, tierId: tier.id, registrationOpen: false });

    const result = (await action(
      makeActionArgs(
        makePostRequest(
          {
            artistName: "The Band",
            email: "band@example.com",
            tierId: String(tier.id),
          },
          event.id,
        ),
        event.id,
      ),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    )) as any;

    expect(result.formState.errors).toContain(
      "Registration is closed for this date.",
    );
  });

  it("still allows editing an existing pending application after registration closes", async () => {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertPerformerTier(seriesId);
    const event = await insertEvent(seriesId, "2099-06-13", {
      registrationOpen: false,
    });
    const [existing] = await db
      .insert(registrationRequests)
      .values({
        eventId: event.id,
        tierId: tier.id,
        userId: "u1",
        status: "pending",
        additionalInfo: { artistName: "Old Name", email: "old@example.com" },
      })
      .returning();

    const result = await action(
      makeActionArgs(
        makePostRequest(
          {
            requestId: String(existing.id),
            artistName: "New Name",
            email: "new@example.com",
          },
          event.id,
        ),
        event.id,
      ),
    );

    expect(result).toEqual({ ok: true });
  });

  it("refuses to edit another user's request", async () => {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertPerformerTier(seriesId);
    const event = await insertEvent(seriesId);
    await insertUser("someone-else");
    const [existing] = await db
      .insert(registrationRequests)
      .values({
        eventId: event.id,
        tierId: tier.id,
        userId: "someone-else",
        status: "pending",
        additionalInfo: { artistName: "Old Name", email: "old@example.com" },
      })
      .returning();

    await expect(
      action(
        makeActionArgs(
          makePostRequest(
            {
              requestId: String(existing.id),
              artistName: "New Name",
              email: "new@example.com",
            },
            event.id,
          ),
          event.id,
        ),
      ),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("applies to an explicitly-submitted second approval tier rather than the series' performer tier", async () => {
    const seriesId = await insertShowcaseSeries();
    await insertPerformerTier(seriesId);
    const headlinerTier = await insertApprovalTier(seriesId);
    const event = await insertEvent(seriesId);

    const result = await action(
      makeActionArgs(
        makePostRequest(
          {
            artistName: "The Headliner",
            email: "headliner@example.com",
            tierId: String(headlinerTier.id),
          },
          event.id,
        ),
        event.id,
      ),
    );

    expect(result).toBeInstanceOf(Response);
    expect((result as Response).headers.get("Location")).toBe(
      "/showcase-request-submitted",
    );

    const requests = await db
      .select()
      .from(registrationRequests)
      .where(eq(registrationRequests.eventId, event.id));
    expect(requests).toHaveLength(1);
    expect(requests[0].tierId).toBe(headlinerTier.id);
  });

  it("returns a SetupIntent client secret instead of redirecting for a priced tier's new application", async () => {
    const seriesId = await insertShowcaseSeries();
    const headlinerTier = await insertApprovalTier(seriesId);
    await db
      .insert(seriesTierDefaults)
      .values({ seriesId, tierId: headlinerTier.id, defaultPrice: 2000 });
    const event = await insertEvent(seriesId);

    const result = (await action(
      makeActionArgs(
        makePostRequest(
          {
            artistName: "The Headliner",
            email: "headliner@example.com",
            tierId: String(headlinerTier.id),
          },
          event.id,
        ),
        event.id,
      ),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    )) as any;

    expect(result).not.toBeInstanceOf(Response);
    expect(result.applicationCardSetup.clientSecret).toBe("seti_test_secret");
    expect(mockSetupIntentsCreate).toHaveBeenCalled();

    const requests = await db
      .select()
      .from(registrationRequests)
      .where(eq(registrationRequests.eventId, event.id));
    expect(requests).toHaveLength(1);
    expect(requests[0].id).toBe(result.applicationCardSetup.requestId);
    expect(requests[0].status).toBe("pending");
  });
});

// ── action: withdrawRequest ─────────────────────────────────────────────────────

describe("events/detail action — withdrawRequest", () => {
  it("withdraws the caller's own pending application", async () => {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertPerformerTier(seriesId);
    const event = await insertEvent(seriesId);
    const [req] = await db
      .insert(registrationRequests)
      .values({
        eventId: event.id,
        tierId: tier.id,
        userId: "u1",
        status: "pending",
        additionalInfo: { artistName: "The Band", email: "band@example.com" },
      })
      .returning();

    const result = await action(
      makeActionArgs(
        makePostRequest(
          { _action: "withdrawRequest", requestId: String(req.id) },
          event.id,
        ),
        event.id,
      ),
    );

    expect(result).toBeInstanceOf(Response);
    expect((result as Response).headers.get("Location")).toBe(
      `/events/${event.id}`,
    );

    const updated = await db.query.registrationRequests.findFirst({
      where: eq(registrationRequests.id, req.id),
    });
    expect(updated?.status).toBe("withdrawn");
  });

  it("refuses to withdraw another user's application", async () => {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertPerformerTier(seriesId);
    const event = await insertEvent(seriesId);
    await insertUser("someone-else");
    const [req] = await db
      .insert(registrationRequests)
      .values({
        eventId: event.id,
        tierId: tier.id,
        userId: "someone-else",
        status: "pending",
        additionalInfo: { artistName: "The Band", email: "band@example.com" },
      })
      .returning();

    const result = (await action(
      makeActionArgs(
        makePostRequest(
          { _action: "withdrawRequest", requestId: String(req.id) },
          event.id,
        ),
        event.id,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ),
    )) as any;

    expect(result).not.toBeInstanceOf(Response);
    expect(result.error).toBeDefined();

    const unchanged = await db.query.registrationRequests.findFirst({
      where: eq(registrationRequests.id, req.id),
    });
    expect(unchanged?.status).toBe("pending");
  });

  it("redirects to login when not authenticated", async () => {
    currentUserId = null;
    const seriesId = await insertShowcaseSeries();
    const tier = await insertPerformerTier(seriesId);
    const event = await insertEvent(seriesId);
    const [req] = await db
      .insert(registrationRequests)
      .values({
        eventId: event.id,
        tierId: tier.id,
        userId: "u1",
        status: "pending",
        additionalInfo: { artistName: "The Band", email: "band@example.com" },
      })
      .returning();

    const result = await action(
      makeActionArgs(
        makePostRequest(
          { _action: "withdrawRequest", requestId: String(req.id) },
          event.id,
        ),
        event.id,
      ),
    );

    expect(result).toBeInstanceOf(Response);
    expect((result as Response).headers.get("Location")).toContain("/login");
  });
});

describe("events/detail action — withdrawConfirmedRegistration", () => {
  async function insertConfirmedApplication(userId = "u1") {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertPerformerTier(seriesId);
    const event = await insertEvent(seriesId);
    const [req] = await db
      .insert(registrationRequests)
      .values({
        eventId: event.id,
        tierId: tier.id,
        userId,
        status: "accepted",
        additionalInfo: {
          answers: { artistName: "The Band", email: "band@example.com" },
        },
      })
      .returning();
    const [reg] = await db
      .insert(registrations)
      .values({
        eventId: event.id,
        tierId: tier.id,
        userId,
        requestId: req.id,
        status: "confirmed",
      })
      .returning();

    return { event, req, reg };
  }

  it("withdraws the caller's own confirmed registration", async () => {
    await ensureMockUser();
    const { event, req, reg } = await insertConfirmedApplication();

    const result = await action(
      makeActionArgs(
        makePostRequest(
          {
            _action: "withdrawConfirmedRegistration",
            registrationId: String(reg.id),
          },
          event.id,
        ),
        event.id,
      ),
    );

    expect(result).toBeInstanceOf(Response);
    expect((result as Response).headers.get("Location")).toBe(
      `/events/${event.id}`,
    );

    const updatedReg = await db.query.registrations.findFirst({
      where: eq(registrations.id, reg.id),
    });
    expect(updatedReg?.status).toBe("cancelled");

    const updatedReq = await db.query.registrationRequests.findFirst({
      where: eq(registrationRequests.id, req.id),
    });
    expect(updatedReq?.status).toBe("withdrawn");
  });

  it("refuses to withdraw another user's registration", async () => {
    await ensureMockUser();
    await insertUser("someone-else");
    const { event, reg } = await insertConfirmedApplication("someone-else");

    const result = (await action(
      makeActionArgs(
        makePostRequest(
          {
            _action: "withdrawConfirmedRegistration",
            registrationId: String(reg.id),
          },
          event.id,
        ),
        event.id,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ),
    )) as any;

    expect(result).not.toBeInstanceOf(Response);
    expect(result.error).toBeDefined();

    const unchanged = await db.query.registrations.findFirst({
      where: eq(registrations.id, reg.id),
    });
    expect(unchanged?.status).toBe("confirmed");
  });

  it("redirects to login when not authenticated", async () => {
    currentUserId = null;
    await insertUser("u1");
    const { event, reg } = await insertConfirmedApplication();

    const result = await action(
      makeActionArgs(
        makePostRequest(
          {
            _action: "withdrawConfirmedRegistration",
            registrationId: String(reg.id),
          },
          event.id,
        ),
        event.id,
      ),
    );

    expect(result).toBeInstanceOf(Response);
    expect((result as Response).headers.get("Location")).toContain("/login");
  });
});

// ── action: rsvp / cancelRsvp ──────────────────────────────────────────────────

describe("events/detail action — rsvp", () => {
  it("creates a confirmed registration for a public, non-approval tier", async () => {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertAttendeeTier(seriesId);
    const event = await insertEvent(seriesId);

    const result = await action(
      makeActionArgs(
        makePostRequest({ _action: "rsvp", tierId: String(tier.id) }, event.id),
        event.id,
      ),
    );

    expect(result).toBeInstanceOf(Response);
    expect((result as Response).headers.get("Location")).toBe(
      `/events/${event.id}`,
    );

    const regs = await db
      .select()
      .from(registrations)
      .where(eq(registrations.eventId, event.id));
    expect(regs).toHaveLength(1);
    expect(regs[0]).toMatchObject({ tierId: tier.id, status: "confirmed" });
    expect(mockSendRsvpConfirmation).toHaveBeenCalledTimes(1);
  });

  it("waitlists once a series-level default capacity is reached, even with no event-level override row", async () => {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertAttendeeTier(seriesId);
    const event = await insertEvent(seriesId);
    await db
      .insert(seriesTierDefaults)
      .values({ seriesId, tierId: tier.id, defaultCapacity: 1 });
    await insertUser("u2");
    await db.insert(registrations).values({
      eventId: event.id,
      tierId: tier.id,
      userId: "u2",
      status: "confirmed",
    });

    await action(
      makeActionArgs(
        makePostRequest({ _action: "rsvp", tierId: String(tier.id) }, event.id),
        event.id,
      ),
    );

    const reg = await db.query.registrations.findFirst({
      where: eq(registrations.userId, "u1"),
    });
    expect(reg?.status).toBe("waitlisted");
    expect(mockSendWaitlistNotice).toHaveBeenCalledTimes(1);
    expect(mockSendRsvpConfirmation).not.toHaveBeenCalled();
  });

  it("rejects an rsvp submission targeting an approval-gated tier", async () => {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertPerformerTier(seriesId);
    const event = await insertEvent(seriesId);

    const result = (await action(
      makeActionArgs(
        makePostRequest({ _action: "rsvp", tierId: String(tier.id) }, event.id),
        event.id,
      ),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    )) as any;

    expect(result).not.toBeInstanceOf(Response);
    expect(result.error).toBeDefined();

    const regs = await db
      .select()
      .from(registrations)
      .where(eq(registrations.eventId, event.id));
    expect(regs).toHaveLength(0);
  });

  it("redirects to login when not authenticated", async () => {
    currentUserId = null;
    const seriesId = await insertShowcaseSeries();
    const tier = await insertAttendeeTier(seriesId);
    const event = await insertEvent(seriesId);

    const result = await action(
      makeActionArgs(
        makePostRequest({ _action: "rsvp", tierId: String(tier.id) }, event.id),
        event.id,
      ),
    );

    expect(result).toBeInstanceOf(Response);
    expect((result as Response).headers.get("Location")).toContain("/login");
  });

  it("rejects an rsvp submission when the event has registration closed", async () => {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertAttendeeTier(seriesId);
    const event = await insertEvent(seriesId, "2099-06-13", {
      registrationOpen: false,
    });

    const result = (await action(
      makeActionArgs(
        makePostRequest({ _action: "rsvp", tierId: String(tier.id) }, event.id),
        event.id,
      ),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    )) as any;

    expect(result).not.toBeInstanceOf(Response);
    expect(result.error).toBe("Registration is closed for this event");

    const regs = await db
      .select()
      .from(registrations)
      .where(eq(registrations.eventId, event.id));
    expect(regs).toHaveLength(0);
  });

  it("rejects an rsvp submission when the tier has been closed", async () => {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertAttendeeTier(seriesId);
    const event = await insertEvent(seriesId);
    await db
      .insert(eventTierSettings)
      .values({ eventId: event.id, tierId: tier.id, registrationOpen: false });

    const result = (await action(
      makeActionArgs(
        makePostRequest({ _action: "rsvp", tierId: String(tier.id) }, event.id),
        event.id,
      ),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    )) as any;

    expect(result).not.toBeInstanceOf(Response);
    expect(result.error).toBe("Registration is closed for this tier");

    const regs = await db
      .select()
      .from(registrations)
      .where(eq(registrations.eventId, event.id));
    expect(regs).toHaveLength(0);
  });

  it("cancels an existing confirmed registration", async () => {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertAttendeeTier(seriesId);
    const event = await insertEvent(seriesId);
    const [reg] = await db
      .insert(registrations)
      .values({
        eventId: event.id,
        tierId: tier.id,
        userId: "u1",
        status: "confirmed",
      })
      .returning();

    const result = await action(
      makeActionArgs(
        makePostRequest(
          { _action: "cancelRsvp", registrationId: String(reg.id) },
          event.id,
        ),
        event.id,
      ),
    );

    expect(result).toBeInstanceOf(Response);
    expect((result as Response).headers.get("Location")).toBe(
      `/events/${event.id}`,
    );

    const updated = await db.query.registrations.findFirst({
      where: eq(registrations.id, reg.id),
    });
    expect(updated?.status).toBe("cancelled");
    expect(mockSendRsvpCancellation).toHaveBeenCalledTimes(1);
    expect(mockSendRsvpCancellation).toHaveBeenCalledWith(
      expect.objectContaining({ id: "u1" }),
      expect.objectContaining({ id: event.id }),
      expect.anything(),
      "confirmed",
    );
  });

  it("allows re-RSVPing after a previous cancellation, keeping the old row as history", async () => {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertAttendeeTier(seriesId);
    const event = await insertEvent(seriesId);
    const [reg] = await db
      .insert(registrations)
      .values({
        eventId: event.id,
        tierId: tier.id,
        userId: "u1",
        status: "confirmed",
      })
      .returning();

    await action(
      makeActionArgs(
        makePostRequest(
          { _action: "cancelRsvp", registrationId: String(reg.id) },
          event.id,
        ),
        event.id,
      ),
    );

    const result = await action(
      makeActionArgs(
        makePostRequest({ _action: "rsvp", tierId: String(tier.id) }, event.id),
        event.id,
      ),
    );

    expect(result).toBeInstanceOf(Response);
    expect((result as Response).headers.get("Location")).toBe(
      `/events/${event.id}`,
    );

    const regs = await db
      .select()
      .from(registrations)
      .where(eq(registrations.eventId, event.id));
    expect(regs).toHaveLength(2);
    expect(regs).toContainEqual(
      expect.objectContaining({ id: reg.id, status: "cancelled" }),
    );
    expect(regs).toContainEqual(
      expect.objectContaining({ status: "confirmed" }),
    );
  });

  it("throws rather than silently no-opping on a repeat submission while already active", async () => {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertAttendeeTier(seriesId);
    const event = await insertEvent(seriesId);
    await db.insert(registrations).values({
      eventId: event.id,
      tierId: tier.id,
      userId: "u1",
      status: "confirmed",
    });

    await expect(
      action(
        makeActionArgs(
          makePostRequest(
            { _action: "rsvp", tierId: String(tier.id) },
            event.id,
          ),
          event.id,
        ),
      ),
    ).rejects.toThrow(/registrations/);

    const regs = await db
      .select()
      .from(registrations)
      .where(eq(registrations.eventId, event.id));
    expect(regs).toHaveLength(1);
    expect(regs[0]).toMatchObject({ status: "confirmed" });
    expect(mockSendRsvpConfirmation).not.toHaveBeenCalled();
  });

  it("promotes the oldest waitlisted registrant when a confirmed spot is cancelled", async () => {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertAttendeeTier(seriesId);
    const event = await insertEvent(seriesId);
    // A tier only has a waitlist when it's full.
    await db
      .insert(eventTierSettings)
      .values({ eventId: event.id, tierId: tier.id, capacity: 1 });
    const [reg] = await db
      .insert(registrations)
      .values({
        eventId: event.id,
        tierId: tier.id,
        userId: "u1",
        status: "confirmed",
      })
      .returning();
    await insertUser("u2");
    await insertUser("u3");
    const [firstWaitlisted] = await db
      .insert(registrations)
      .values({
        eventId: event.id,
        tierId: tier.id,
        userId: "u2",
        status: "waitlisted",
      })
      .returning();
    await db.insert(registrations).values({
      eventId: event.id,
      tierId: tier.id,
      userId: "u3",
      status: "waitlisted",
    });

    await action(
      makeActionArgs(
        makePostRequest(
          { _action: "cancelRsvp", registrationId: String(reg.id) },
          event.id,
        ),
        event.id,
      ),
    );

    const promoted = await db.query.registrations.findFirst({
      where: eq(registrations.id, firstWaitlisted.id),
    });
    expect(promoted?.status).toBe("confirmed");

    const stillWaitlisted = await db.query.registrations.findMany({
      where: eq(registrations.tierId, tier.id),
    });
    expect(stillWaitlisted.find((r) => r.userId === "u3")?.status).toBe(
      "waitlisted",
    );

    expect(mockSendWaitlistPromotion).toHaveBeenCalledTimes(1);
    expect(mockSendWaitlistPromotion).toHaveBeenCalledWith(
      expect.objectContaining({ email: "u2@example.com" }),
      expect.objectContaining({ id: event.id }),
      expect.anything(),
      null,
    );
  });

  it("does not promote anyone when cancelling with no waitlist", async () => {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertAttendeeTier(seriesId);
    const event = await insertEvent(seriesId);
    const [reg] = await db
      .insert(registrations)
      .values({
        eventId: event.id,
        tierId: tier.id,
        userId: "u1",
        status: "confirmed",
      })
      .returning();

    await action(
      makeActionArgs(
        makePostRequest(
          { _action: "cancelRsvp", registrationId: String(reg.id) },
          event.id,
        ),
        event.id,
      ),
    );

    expect(mockSendWaitlistPromotion).not.toHaveBeenCalled();
  });

  it("does not promote anyone when a waitlisted registrant cancels their own spot", async () => {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertAttendeeTier(seriesId);
    const event = await insertEvent(seriesId);
    await insertUser("u2");
    const [reg] = await db
      .insert(registrations)
      .values({
        eventId: event.id,
        tierId: tier.id,
        userId: "u1",
        status: "waitlisted",
      })
      .returning();
    await db.insert(registrations).values({
      eventId: event.id,
      tierId: tier.id,
      userId: "u2",
      status: "waitlisted",
    });

    await action(
      makeActionArgs(
        makePostRequest(
          { _action: "cancelRsvp", registrationId: String(reg.id) },
          event.id,
        ),
        event.id,
      ),
    );

    const stillWaitlisted = await db.query.registrations.findFirst({
      where: eq(registrations.userId, "u2"),
    });
    expect(stillWaitlisted?.status).toBe("waitlisted");
    expect(mockSendWaitlistPromotion).not.toHaveBeenCalled();
    expect(mockSendRsvpCancellation).toHaveBeenCalledWith(
      expect.objectContaining({ id: "u1" }),
      expect.objectContaining({ id: event.id }),
      expect.anything(),
      "waitlisted",
    );
  });

  it("creates an awaiting_payment registration and a pending payment for a priced tier", async () => {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertAttendeeTier(seriesId);
    const event = await insertEvent(seriesId);
    await db
      .insert(eventTierSettings)
      .values({ eventId: event.id, tierId: tier.id, price: 2000 });

    const result = (await action(
      makeActionArgs(
        makePostRequest({ _action: "rsvp", tierId: String(tier.id) }, event.id),
        event.id,
      ),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    )) as any;

    expect(result).not.toBeInstanceOf(Response);
    expect(result.awaitingPayment).toMatchObject({
      status: "awaiting_payment",
      clientSecret: "pi_test_secret",
    });
    expect(mockPaymentIntentsCreate).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 2000, currency: "usd" }),
    );
    // Nothing to notify yet — the webhook confirms once payment succeeds.
    expect(mockSendRsvpConfirmation).not.toHaveBeenCalled();

    const reg = await db.query.registrations.findFirst({
      where: eq(registrations.eventId, event.id),
    });
    expect(reg?.status).toBe("awaiting_payment");

    const payment = await db.query.payments.findFirst({
      where: eq(payments.registrationId, reg!.id),
    });
    expect(payment).toMatchObject({
      stripePaymentIntentId: "pi_test",
      amount: 2000,
      status: "pending",
    });
  });

  it("waitlists a priced tier at capacity without creating a payment", async () => {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertAttendeeTier(seriesId);
    const event = await insertEvent(seriesId);
    await db
      .insert(eventTierSettings)
      .values({ eventId: event.id, tierId: tier.id, price: 2000, capacity: 1 });
    await insertUser("u2");
    await db.insert(registrations).values({
      eventId: event.id,
      tierId: tier.id,
      userId: "u2",
      status: "confirmed",
    });

    await action(
      makeActionArgs(
        makePostRequest({ _action: "rsvp", tierId: String(tier.id) }, event.id),
        event.id,
      ),
    );

    const reg = await db.query.registrations.findFirst({
      where: eq(registrations.userId, "u1"),
    });
    expect(reg?.status).toBe("waitlisted");
    expect(mockPaymentIntentsCreate).not.toHaveBeenCalled();
  });

  it("rolls back to cancelled and returns an error when Stripe fails to create the PaymentIntent", async () => {
    mockPaymentIntentsCreate.mockRejectedValueOnce(new Error("boom"));
    const seriesId = await insertShowcaseSeries();
    const tier = await insertAttendeeTier(seriesId);
    const event = await insertEvent(seriesId);
    await db
      .insert(eventTierSettings)
      .values({ eventId: event.id, tierId: tier.id, price: 2000 });

    const result = (await action(
      makeActionArgs(
        makePostRequest({ _action: "rsvp", tierId: String(tier.id) }, event.id),
        event.id,
      ),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    )) as any;

    expect(result.error).toBeDefined();

    const reg = await db.query.registrations.findFirst({
      where: eq(registrations.eventId, event.id),
    });
    expect(reg?.status).toBe("cancelled");

    const payment = await db.query.payments.findFirst({
      where: eq(payments.registrationId, reg!.id),
    });
    expect(payment).toBeUndefined();
  });

  // #174 — the RSVP path's answers to a tier's registrationTierFields.
  it("rejects an rsvp submission missing a required answer", async () => {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertAttendeeTier(seriesId);
    const event = await insertEvent(seriesId);
    await insertEventTierFields(event.id, tier.id, [
      { slug: "dietary", label: "Dietary restrictions", required: true },
    ]);

    const result = (await action(
      makeActionArgs(
        makePostRequest({ _action: "rsvp", tierId: String(tier.id) }, event.id),
        event.id,
      ),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    )) as any;

    expect(result).not.toBeInstanceOf(Response);
    expect(result.error).toBe("Dietary restrictions is required");

    const regs = await db
      .select()
      .from(registrations)
      .where(eq(registrations.eventId, event.id));
    expect(regs).toHaveLength(0);
  });

  it("stores submitted answers on the new registration", async () => {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertAttendeeTier(seriesId);
    const event = await insertEvent(seriesId);
    await insertEventTierFields(event.id, tier.id, [
      { slug: "dietary", label: "Dietary restrictions", required: true },
    ]);

    const result = await action(
      makeActionArgs(
        makePostRequest(
          {
            _action: "rsvp",
            tierId: String(tier.id),
            answers: JSON.stringify({ dietary: "Vegan" }),
          },
          event.id,
        ),
        event.id,
      ),
    );

    expect(result).toBeInstanceOf(Response);
    const reg = await db.query.registrations.findFirst({
      where: eq(registrations.eventId, event.id),
    });
    expect(reg?.additionalInfo).toEqual({ answers: { dietary: "Vegan" } });
  });
});

describe("events/detail action — updateRsvpAnswers", () => {
  it("redirects to login when not authenticated", async () => {
    currentUserId = null;
    const seriesId = await insertShowcaseSeries();
    const tier = await insertAttendeeTier(seriesId);
    const event = await insertEvent(seriesId);
    const [reg] = await db
      .insert(registrations)
      .values({
        eventId: event.id,
        tierId: tier.id,
        userId: "u1",
        status: "confirmed",
      })
      .returning();

    const result = (await action(
      makeActionArgs(
        makePostRequest(
          {
            _action: "updateRsvpAnswers",
            registrationId: String(reg.id),
            answers: JSON.stringify({}),
          },
          event.id,
        ),
        event.id,
      ),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    )) as any;

    expect(result).toEqual({ error: "Not authorized" });
  });

  it("rejects a user who doesn't own the registration", async () => {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertAttendeeTier(seriesId);
    const event = await insertEvent(seriesId);
    await insertUser("u2");
    const [reg] = await db
      .insert(registrations)
      .values({
        eventId: event.id,
        tierId: tier.id,
        userId: "u2",
        status: "confirmed",
      })
      .returning();

    const result = (await action(
      makeActionArgs(
        makePostRequest(
          {
            _action: "updateRsvpAnswers",
            registrationId: String(reg.id),
            answers: JSON.stringify({}),
          },
          event.id,
        ),
        event.id,
      ),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    )) as any;

    expect(result).toEqual({ error: "Not authorized" });
  });

  it("rejects a submission missing a required answer", async () => {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertAttendeeTier(seriesId);
    const event = await insertEvent(seriesId);
    await insertEventTierFields(event.id, tier.id, [
      { slug: "dietary", label: "Dietary restrictions", required: true },
    ]);
    const [reg] = await db
      .insert(registrations)
      .values({
        eventId: event.id,
        tierId: tier.id,
        userId: "u1",
        status: "confirmed",
        additionalInfo: { answers: { dietary: "Vegan" } },
      })
      .returning();

    const result = (await action(
      makeActionArgs(
        makePostRequest(
          {
            _action: "updateRsvpAnswers",
            registrationId: String(reg.id),
            answers: JSON.stringify({ dietary: "" }),
          },
          event.id,
        ),
        event.id,
      ),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    )) as any;

    expect(result.error).toBe("Dietary restrictions is required");
  });

  it("updates the registration's stored answers", async () => {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertAttendeeTier(seriesId);
    const event = await insertEvent(seriesId);
    await insertEventTierFields(event.id, tier.id, [
      { slug: "dietary", label: "Dietary restrictions", required: false },
    ]);
    const [reg] = await db
      .insert(registrations)
      .values({
        eventId: event.id,
        tierId: tier.id,
        userId: "u1",
        status: "confirmed",
        additionalInfo: { answers: { dietary: "Vegan" } },
      })
      .returning();

    const result = (await action(
      makeActionArgs(
        makePostRequest(
          {
            _action: "updateRsvpAnswers",
            registrationId: String(reg.id),
            answers: JSON.stringify({ dietary: "Gluten-free" }),
          },
          event.id,
        ),
        event.id,
      ),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    )) as any;

    expect(result).toEqual({ updatedRsvpAnswers: true });

    const updated = await db.query.registrations.findFirst({
      where: eq(registrations.id, reg.id),
    });
    expect(updated?.additionalInfo).toEqual({
      answers: { dietary: "Gluten-free" },
    });
  });
});

// ── action: cancelPendingPayment ────────────────────────────────────────────────

describe("events/detail action — cancelPendingPayment", () => {
  it("cancels an awaiting_payment registration and its PaymentIntent", async () => {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertAttendeeTier(seriesId);
    const event = await insertEvent(seriesId);
    const [reg] = await db
      .insert(registrations)
      .values({
        eventId: event.id,
        tierId: tier.id,
        userId: "u1",
        status: "awaiting_payment",
      })
      .returning();
    await db.insert(payments).values({
      registrationId: reg.id,
      stripePaymentIntentId: "pi_abandoned",
      amount: 2000,
      currency: "usd",
      status: "pending",
    });

    const result = (await action(
      makeActionArgs(
        makePostRequest(
          { _action: "cancelPendingPayment", registrationId: String(reg.id) },
          event.id,
        ),
        event.id,
      ),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    )) as any;

    expect(result.ok).toBe(true);
    expect(mockPaymentIntentsCancel).toHaveBeenCalledWith("pi_abandoned");

    const updated = await db.query.registrations.findFirst({
      where: eq(registrations.id, reg.id),
    });
    expect(updated?.status).toBe("cancelled");
  });

  it("is a no-op if the registration was already resolved", async () => {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertAttendeeTier(seriesId);
    const event = await insertEvent(seriesId);
    const [reg] = await db
      .insert(registrations)
      .values({
        eventId: event.id,
        tierId: tier.id,
        userId: "u1",
        status: "confirmed",
      })
      .returning();

    const result = (await action(
      makeActionArgs(
        makePostRequest(
          { _action: "cancelPendingPayment", registrationId: String(reg.id) },
          event.id,
        ),
        event.id,
      ),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    )) as any;

    expect(result.ok).toBe(true);
    expect(mockPaymentIntentsCancel).not.toHaveBeenCalled();

    const unchanged = await db.query.registrations.findFirst({
      where: eq(registrations.id, reg.id),
    });
    expect(unchanged?.status).toBe("confirmed");
  });

  it("refuses to cancel another user's pending registration", async () => {
    await insertUser("u2");
    const seriesId = await insertShowcaseSeries();
    const tier = await insertAttendeeTier(seriesId);
    const event = await insertEvent(seriesId);
    const [reg] = await db
      .insert(registrations)
      .values({
        eventId: event.id,
        tierId: tier.id,
        userId: "u2",
        status: "awaiting_payment",
      })
      .returning();

    const result = (await action(
      makeActionArgs(
        makePostRequest(
          { _action: "cancelPendingPayment", registrationId: String(reg.id) },
          event.id,
        ),
        event.id,
      ),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    )) as any;

    expect(result.error).toBe("Not authorized");

    const unchanged = await db.query.registrations.findFirst({
      where: eq(registrations.id, reg.id),
    });
    expect(unchanged?.status).toBe("awaiting_payment");
  });

  it("requires authentication", async () => {
    currentUserId = null;
    const seriesId = await insertShowcaseSeries();
    const tier = await insertAttendeeTier(seriesId);
    const event = await insertEvent(seriesId);
    const [reg] = await db
      .insert(registrations)
      .values({
        eventId: event.id,
        tierId: tier.id,
        userId: "u1",
        status: "awaiting_payment",
      })
      .returning();

    const result = (await action(
      makeActionArgs(
        makePostRequest(
          { _action: "cancelPendingPayment", registrationId: String(reg.id) },
          event.id,
        ),
        event.id,
      ),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    )) as any;

    expect(result.error).toBe("Not authorized");
  });
});

// ── action: rsvp / cancelRsvp — host notifications ─────────────────────────────

describe("events/detail action — host notifications", () => {
  it("notifies an event host when someone RSVPs", async () => {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertAttendeeTier(seriesId);
    const event = await insertEvent(seriesId);
    await insertEventHost(event.id, "host1");

    await action(
      makeActionArgs(
        makePostRequest({ _action: "rsvp", tierId: String(tier.id) }, event.id),
        event.id,
      ),
    );

    expect(mockSendHostRsvpNotification).toHaveBeenCalledTimes(1);
    expect(mockSendHostRsvpNotification).toHaveBeenCalledWith(
      expect.objectContaining({ email: "host1@example.com" }),
      expect.objectContaining({ id: "u1" }),
      expect.objectContaining({ id: event.id }),
      expect.anything(),
      "confirmed",
    );
  });

  it("notifies a host with a waitlisted status when the tier is full", async () => {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertAttendeeTier(seriesId);
    const event = await insertEvent(seriesId);
    await insertEventHost(event.id, "host1");
    await insertUser("u2");
    await db.insert(registrations).values({
      eventId: event.id,
      tierId: tier.id,
      userId: "u2",
      status: "confirmed",
    });
    await db
      .insert(eventTierSettings)
      .values({ eventId: event.id, tierId: tier.id, capacity: 1 });

    await action(
      makeActionArgs(
        makePostRequest({ _action: "rsvp", tierId: String(tier.id) }, event.id),
        event.id,
      ),
    );

    expect(mockSendHostRsvpNotification).toHaveBeenCalledWith(
      expect.objectContaining({ email: "host1@example.com" }),
      expect.objectContaining({ id: "u1" }),
      expect.objectContaining({ id: event.id }),
      expect.anything(),
      "waitlisted",
    );
  });

  it("does not notify a host who has turned off host-activity notifications", async () => {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertAttendeeTier(seriesId);
    const event = await insertEvent(seriesId);
    await insertEventHost(event.id, "host1", { notifyOnHostActivity: false });

    await action(
      makeActionArgs(
        makePostRequest({ _action: "rsvp", tierId: String(tier.id) }, event.id),
        event.id,
      ),
    );

    expect(mockSendHostRsvpNotification).not.toHaveBeenCalled();
  });

  it("notifies an event host when an attendee cancels", async () => {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertAttendeeTier(seriesId);
    const event = await insertEvent(seriesId);
    await insertEventHost(event.id, "host1");
    const [reg] = await db
      .insert(registrations)
      .values({
        eventId: event.id,
        tierId: tier.id,
        userId: "u1",
        status: "confirmed",
      })
      .returning();

    await action(
      makeActionArgs(
        makePostRequest(
          { _action: "cancelRsvp", registrationId: String(reg.id) },
          event.id,
        ),
        event.id,
      ),
    );

    expect(mockSendHostCancellationNotification).toHaveBeenCalledTimes(1);
    expect(mockSendHostCancellationNotification).toHaveBeenCalledWith(
      expect.objectContaining({ email: "host1@example.com" }),
      expect.objectContaining({ id: "u1" }),
      expect.objectContaining({ id: event.id }),
      expect.anything(),
      "confirmed",
    );
  });

  it("notifies an event host with waitlisted status when a waitlisted attendee cancels", async () => {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertAttendeeTier(seriesId);
    const event = await insertEvent(seriesId);
    await insertEventHost(event.id, "host1");
    const [reg] = await db
      .insert(registrations)
      .values({
        eventId: event.id,
        tierId: tier.id,
        userId: "u1",
        status: "waitlisted",
      })
      .returning();

    await action(
      makeActionArgs(
        makePostRequest(
          { _action: "cancelRsvp", registrationId: String(reg.id) },
          event.id,
        ),
        event.id,
      ),
    );

    expect(mockSendHostCancellationNotification).toHaveBeenCalledWith(
      expect.objectContaining({ email: "host1@example.com" }),
      expect.objectContaining({ id: "u1" }),
      expect.objectContaining({ id: event.id }),
      expect.anything(),
      "waitlisted",
    );
  });

  it("notifies an event host when a waitlisted registrant is promoted", async () => {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertAttendeeTier(seriesId);
    const event = await insertEvent(seriesId);
    await insertEventHost(event.id, "host1");
    const [reg] = await db
      .insert(registrations)
      .values({
        eventId: event.id,
        tierId: tier.id,
        userId: "u1",
        status: "confirmed",
      })
      .returning();
    await insertUser("u2");
    await db.insert(registrations).values({
      eventId: event.id,
      tierId: tier.id,
      userId: "u2",
      status: "waitlisted",
    });

    await action(
      makeActionArgs(
        makePostRequest(
          { _action: "cancelRsvp", registrationId: String(reg.id) },
          event.id,
        ),
        event.id,
      ),
    );

    expect(mockSendHostWaitlistPromotionNotification).toHaveBeenCalledTimes(1);
    expect(mockSendHostWaitlistPromotionNotification).toHaveBeenCalledWith(
      expect.objectContaining({ email: "host1@example.com" }),
      expect.objectContaining({ email: "u2@example.com" }),
      expect.objectContaining({ id: event.id }),
      expect.anything(),
    );
  });
});

// ── action: comment ─────────────────────────────────────────────────────────

describe("events/detail action — comment", () => {
  it("redirects to login when not authenticated", async () => {
    currentUserId = null;
    const seriesId = await insertShowcaseSeries();
    const event = await insertEvent(seriesId);

    const result = await action(
      makeActionArgs(
        makePostRequest({ _action: "comment", body: "Great show!" }, event.id),
        event.id,
      ),
    );

    expect(result).toBeInstanceOf(Response);
    expect((result as Response).headers.get("Location")).toContain("/login");
    const rows = await db
      .select()
      .from(eventComments)
      .where(eq(eventComments.eventId, event.id));
    expect(rows).toHaveLength(0);
  });

  it("records a top-level comment from the logged-in user", async () => {
    const seriesId = await insertShowcaseSeries();
    const event = await insertEvent(seriesId);
    await ensureMockUser();

    const result = (await action(
      makeActionArgs(
        makePostRequest({ _action: "comment", body: "Great show!" }, event.id),
        event.id,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ),
    )) as any;

    expect(result.comment).toMatchObject({
      eventId: event.id,
      userId: "u1",
      body: "Great show!",
      parentCommentId: null,
    });
  });

  it("records a reply with a valid parentCommentId", async () => {
    const seriesId = await insertShowcaseSeries();
    const event = await insertEvent(seriesId);
    await ensureMockUser();
    const [parent] = await db
      .insert(eventComments)
      .values({ eventId: event.id, userId: "u1", body: "Top level" })
      .returning();

    const result = (await action(
      makeActionArgs(
        makePostRequest(
          {
            _action: "comment",
            body: "A reply",
            parentCommentId: String(parent.id),
          },
          event.id,
        ),
        event.id,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ),
    )) as any;

    expect(result.comment.parentCommentId).toBe(parent.id);
  });

  it("returns an error for a blank comment", async () => {
    const seriesId = await insertShowcaseSeries();
    const event = await insertEvent(seriesId);
    await ensureMockUser();

    const result = (await action(
      makeActionArgs(
        makePostRequest({ _action: "comment", body: "   " }, event.id),
        event.id,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ),
    )) as any;

    expect(result.error).toBe("Comment can't be empty");
  });

  it("returns an error when comments are disabled on the event", async () => {
    const seriesId = await insertShowcaseSeries();
    const event = await insertEvent(seriesId, "2099-06-13", {
      commentsEnabled: false,
    });
    await ensureMockUser();

    const result = (await action(
      makeActionArgs(
        makePostRequest({ _action: "comment", body: "Great show!" }, event.id),
        event.id,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ),
    )) as any;

    expect(result.error).toBe("Comments are disabled for this event");
    const rows = await db
      .select()
      .from(eventComments)
      .where(eq(eventComments.eventId, event.id));
    expect(rows).toHaveLength(0);
  });

  it("returns an error for a parentCommentId belonging to a different event", async () => {
    const seriesId = await insertShowcaseSeries();
    const event = await insertEvent(seriesId);
    const otherEvent = await insertEvent(seriesId, "2026-07-11");
    await ensureMockUser();
    const [otherParent] = await db
      .insert(eventComments)
      .values({ eventId: otherEvent.id, userId: "u1", body: "Elsewhere" })
      .returning();

    const result = (await action(
      makeActionArgs(
        makePostRequest(
          {
            _action: "comment",
            body: "A reply",
            parentCommentId: String(otherParent.id),
          },
          event.id,
        ),
        event.id,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ),
    )) as any;

    expect(result.error).toBe("Comment not found");
  });

  it("notifies the event's hosts (#143)", async () => {
    const seriesId = await insertShowcaseSeries();
    const event = await insertEvent(seriesId);
    await ensureMockUser();
    await insertEventHost(event.id, "host1");

    await action(
      makeActionArgs(
        makePostRequest({ _action: "comment", body: "Great show!" }, event.id),
        event.id,
      ),
    );

    expect(mockSendHostCommentNotification).toHaveBeenCalledTimes(1);
    const [host, commenter] = mockSendHostCommentNotification.mock.calls[0];
    expect(host.email).toBe("host1@example.com");
    expect(commenter.email).toBe("test@example.com");
  });
});

// ── action: reportComment (#144) ────────────────────────────────────────────

describe("events/detail action — reportComment", () => {
  it("returns 'Not authorized' when not authenticated", async () => {
    currentUserId = null;
    const seriesId = await insertShowcaseSeries();
    const event = await insertEvent(seriesId);
    await ensureMockUser();
    const [comment] = await db
      .insert(eventComments)
      .values({ eventId: event.id, userId: "u1", body: "Great show!" })
      .returning();

    const result = (await action(
      makeActionArgs(
        makePostRequest(
          { _action: "reportComment", commentId: String(comment.id) },
          event.id,
        ),
        event.id,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ),
    )) as any;

    expect(result.error).toBe("Not authorized");
  });

  it("records a report from the logged-in user", async () => {
    const seriesId = await insertShowcaseSeries();
    const event = await insertEvent(seriesId);
    await ensureMockUser();
    await insertUser("author");
    const [comment] = await db
      .insert(eventComments)
      .values({ eventId: event.id, userId: "author", body: "Spam link" })
      .returning();

    const result = await action(
      makeActionArgs(
        makePostRequest(
          { _action: "reportComment", commentId: String(comment.id) },
          event.id,
        ),
        event.id,
      ),
    );

    expect(result).toEqual({ ok: true, isNew: true });
    const rows = await db
      .select()
      .from(reports)
      .where(eq(reports.eventCommentId, comment.id));
    expect(rows).toHaveLength(1);
    expect(rows[0].reporterId).toBe("u1");
  });

  it("returns an error for an unknown comment", async () => {
    const seriesId = await insertShowcaseSeries();
    const event = await insertEvent(seriesId);
    await ensureMockUser();

    const result = (await action(
      makeActionArgs(
        makePostRequest(
          { _action: "reportComment", commentId: "999999" },
          event.id,
        ),
        event.id,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ),
    )) as any;

    expect(result.error).toBe("Comment not found");
  });

  it("notifies superadmins on a genuinely new report", async () => {
    const seriesId = await insertShowcaseSeries();
    const event = await insertEvent(seriesId);
    await ensureMockUser();
    await insertUser("author");
    await insertUser("admin1");
    await db.insert(userRoles).values({ userId: "admin1", role: "superadmin" });
    const [comment] = await db
      .insert(eventComments)
      .values({ eventId: event.id, userId: "author", body: "Spam link" })
      .returning();

    await action(
      makeActionArgs(
        makePostRequest(
          {
            _action: "reportComment",
            commentId: String(comment.id),
            reason: "Spam",
          },
          event.id,
        ),
        event.id,
      ),
    );

    expect(mockSendReportedNotification).toHaveBeenCalledTimes(1);
    const [admin, reporter, summary, reason] =
      mockSendReportedNotification.mock.calls[0];
    expect(admin.email).toBe("admin1@example.com");
    expect(reporter.email).toBe("test@example.com");
    expect(summary.quote).toBe("Spam link");
    expect(reason).toBe("Spam");
  });

  it("does not re-notify admins for a repeat report from the same user", async () => {
    const seriesId = await insertShowcaseSeries();
    const event = await insertEvent(seriesId);
    await ensureMockUser();
    await insertUser("author");
    await insertUser("admin1");
    await db.insert(userRoles).values({ userId: "admin1", role: "superadmin" });
    const [comment] = await db
      .insert(eventComments)
      .values({ eventId: event.id, userId: "author", body: "Spam link" })
      .returning();

    const submit = () =>
      action(
        makeActionArgs(
          makePostRequest(
            { _action: "reportComment", commentId: String(comment.id) },
            event.id,
          ),
          event.id,
        ),
      );
    await submit();
    await submit();

    expect(mockSendReportedNotification).toHaveBeenCalledTimes(1);
  });
});

// ── action: inline moderation (#144 follow-up) ──────────────────────────────

describe("events/detail action — inline moderation", () => {
  it.each([
    "moderateEditComment",
    "moderateDeleteComment",
    "moderateDismissReports",
  ])(
    "returns 'Not authorized' for %s when not a moderator",
    async (actionType) => {
      const seriesId = await insertShowcaseSeries();
      const event = await insertEvent(seriesId);
      await ensureMockUser();
      const [comment] = await db
        .insert(eventComments)
        .values({ eventId: event.id, userId: "u1", body: "Great show!" })
        .returning();

      const result = (await action(
        makeActionArgs(
          makePostRequest(
            { _action: actionType, commentId: String(comment.id), body: "x" },
            event.id,
          ),
          event.id,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
        ),
      )) as any;

      expect(result.error).toBe("Not authorized");
    },
  );

  it("returns 'Not authorized' when logged out", async () => {
    currentUserId = null;
    const seriesId = await insertShowcaseSeries();
    const event = await insertEvent(seriesId);
    await ensureMockUser();
    const [comment] = await db
      .insert(eventComments)
      .values({ eventId: event.id, userId: "u1", body: "Great show!" })
      .returning();

    const result = (await action(
      makeActionArgs(
        makePostRequest(
          { _action: "moderateDeleteComment", commentId: String(comment.id) },
          event.id,
        ),
        event.id,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ),
    )) as any;

    expect(result.error).toBe("Not authorized");
  });

  it("hides the comment for a moderator via moderateDeleteComment", async () => {
    const seriesId = await insertShowcaseSeries();
    const event = await insertEvent(seriesId);
    await ensureMockUser();
    currentUserRoles = ["superadmin"];
    const [comment] = await db
      .insert(eventComments)
      .values({ eventId: event.id, userId: "u1", body: "Spam link" })
      .returning();

    const result = await action(
      makeActionArgs(
        makePostRequest(
          { _action: "moderateDeleteComment", commentId: String(comment.id) },
          event.id,
        ),
        event.id,
      ),
    );

    expect(result).toEqual({ ok: true });
    const updated = await db.query.eventComments.findFirst({
      where: eq(eventComments.id, comment.id),
    });
    expect(updated?.moderationStatus).toBe("hidden");
  });

  it("edits the comment body for a moderator via moderateEditComment", async () => {
    const seriesId = await insertShowcaseSeries();
    const event = await insertEvent(seriesId);
    await ensureMockUser();
    currentUserRoles = ["superadmin"];
    const [comment] = await db
      .insert(eventComments)
      .values({ eventId: event.id, userId: "u1", body: "Original" })
      .returning();

    const result = await action(
      makeActionArgs(
        makePostRequest(
          {
            _action: "moderateEditComment",
            commentId: String(comment.id),
            body: "Edited by moderator",
          },
          event.id,
        ),
        event.id,
      ),
    );

    expect(result).toEqual({ ok: true });
    const updated = await db.query.eventComments.findFirst({
      where: eq(eventComments.id, comment.id),
    });
    expect(updated?.body).toBe("Edited by moderator");
  });

  it("resolves reports without changing the comment via moderateDismissReports", async () => {
    const seriesId = await insertShowcaseSeries();
    const event = await insertEvent(seriesId);
    await ensureMockUser();
    currentUserRoles = ["superadmin"];
    await insertUser("reporter");
    const [comment] = await db
      .insert(eventComments)
      .values({ eventId: event.id, userId: "u1", body: "Fine actually" })
      .returning();
    await db.insert(reports).values({
      kind: "event_comment",
      eventCommentId: comment.id,
      reporterId: "reporter",
    });

    const result = await action(
      makeActionArgs(
        makePostRequest(
          {
            _action: "moderateDismissReports",
            commentId: String(comment.id),
          },
          event.id,
        ),
        event.id,
      ),
    );

    expect(result).toEqual({ ok: true });
    const unchanged = await db.query.eventComments.findFirst({
      where: eq(eventComments.id, comment.id),
    });
    expect(unchanged?.body).toBe("Fine actually");
    const rows = await db
      .select()
      .from(reports)
      .where(eq(reports.eventCommentId, comment.id));
    expect(rows[0].resolved).toBe(true);
  });
});

describe("online join details (#387)", () => {
  async function insertOnlineEvent() {
    const seriesId = await insertShowcaseSeries();
    await db
      .update(eventSeries)
      .set({
        onlineUrl: "https://zoom.us/j/series",
        onlineInstructions: "Passcode: 4567",
      })
      .where(eq(eventSeries.id, seriesId));
    const tier = await insertAttendeeTier(seriesId);
    const event = await insertEvent(seriesId);
    return { event, tier };
  }

  it("tells a visitor the event is online without sending the link anywhere in the loader data", async () => {
    currentUserId = null;
    const { event } = await insertOnlineEvent();

    const result = await loadOrThrow(event.id);

    expect(result.online).toEqual({ isOnline: true, details: null });
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain("zoom.us");
    expect(serialized).not.toContain("4567");
  });

  it("doesn't give the link to a waitlisted member", async () => {
    const { event, tier } = await insertOnlineEvent();
    await db.insert(registrations).values({
      eventId: event.id,
      tierId: tier.id,
      userId: "u1",
      status: "waitlisted",
    });

    const result = await loadOrThrow(event.id);

    expect(result.online.details).toBeNull();
    expect(JSON.stringify(result)).not.toContain("zoom.us");
  });

  it("gives a confirmed attendee the series' link and instructions", async () => {
    const { event, tier } = await insertOnlineEvent();
    await db.insert(registrations).values({
      eventId: event.id,
      tierId: tier.id,
      userId: "u1",
      status: "confirmed",
    });

    const result = await loadOrThrow(event.id);

    expect(result.online).toEqual({
      isOnline: true,
      details: {
        url: "https://zoom.us/j/series",
        instructions: "Passcode: 4567",
      },
    });
    expect(result.googleCalendarUrl).toContain(
      encodeURIComponent("https://zoom.us/j/series"),
    );
  });

  it("isn't online when neither the event nor series has join details", async () => {
    const seriesId = await insertShowcaseSeries();
    const event = await insertEvent(seriesId);

    const result = await loadOrThrow(event.id);

    expect(result.online).toEqual({ isOnline: false, details: null });
  });
});

describe("past events", () => {
  it("flags an event whose date has passed", async () => {
    const seriesId = await insertShowcaseSeries();
    const past = await insertEvent(seriesId, "2020-01-04");
    const future = await insertEvent(seriesId, "2099-01-04");

    expect((await loadOrThrow(past.id)).hasHappened).toBe(true);
    expect((await loadOrThrow(future.id)).hasHappened).toBe(false);
  });

  it("rejects an rsvp for an event that has already happened", async () => {
    const seriesId = await insertShowcaseSeries();
    const tier = await insertAttendeeTier(seriesId);
    const event = await insertEvent(seriesId, "2020-01-04");

    const result = await action(
      makeActionArgs(
        makePostRequest({ _action: "rsvp", tierId: String(tier.id) }, event.id),
        event.id,
      ),
    );

    expect(result).toEqual({ error: "This event has already taken place" });
    expect(await db.select().from(registrations)).toHaveLength(0);
  });
});
