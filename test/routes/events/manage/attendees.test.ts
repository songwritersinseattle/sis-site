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
import { loader, action } from "~/routes/events/manage/attendees";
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
  useFetcher: () => ({ Form: () => null, state: "idle", data: undefined }),
}));

vi.mock("~/components/Box", () => ({ Box: () => null }));
vi.mock("~/components/Button", () => ({ Button: () => null }));
vi.mock("~/components/ConfirmDialog", () => ({ ConfirmDialog: () => null }));

vi.mock("~/lib/auth-context", () => ({
  userContext: { _key: "user" },
  abilityContext: { _key: "ability" },
}));

vi.mock("~/lib/events/manageEventContext", () => ({
  manageEventContext: { _key: "manageEvent" },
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
  sendRsvpConfirmation: vi
    .fn<() => Promise<void>>()
    .mockResolvedValue(undefined),
  sendRsvpCancellation: vi
    .fn<() => Promise<void>>()
    .mockResolvedValue(undefined),
}));

// A manually recorded (cash/check) payment must never reach Stripe — if
// anything tries to build a client, the test fails loudly.
vi.mock("~/lib/stripe.server", () => ({
  getStripeClient: () => {
    throw new Error("Stripe must not be used for a manual registration");
  },
}));

// ── imports after mocks ───────────────────────────────────────────────────────

import { and, eq } from "drizzle-orm";
import { userContext } from "~/lib/auth-context";
import { manageEventContext } from "~/lib/events/manageEventContext";
import { loadEvent } from "~/lib/events/loadEvent.server";
import {
  eventCategories,
  events,
  eventSeries,
  eventTierFields,
  eventTierSettings,
  payments,
  registrationRequests,
  registrationTiers,
  registrations,
} from "~/lib/db/schema";
import {
  sendRsvpCancellation,
  sendRsvpConfirmation,
} from "~/lib/events/emails.server";
import { addEventHostByEmail } from "~/lib/events/hosts.server";
import { insertEvent, insertUser } from "./testFixtures";
import { eventTimes } from "~/test/events";

// ── test database lifecycle ───────────────────────────────────────────────────

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

// ── helpers ───────────────────────────────────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function makeArgs(opts: {
  eventId: number;
  currentUser?: { id: string; roles?: string[] } | null;
  request?: Request;
}): Promise<any> {
  const loaded = (await loadEvent(opts.eventId))!;
  const store = new Map<unknown, unknown>([
    [readDbContext, db],
    [
      userContext,
      opts.currentUser
        ? { ...opts.currentUser, roles: opts.currentUser.roles ?? [] }
        : null,
    ],
    [manageEventContext, { ...loaded, canManageGrants: true }],
  ]);
  return {
    params: { eventId: String(opts.eventId) },
    request: opts.request ?? new Request("http://localhost/"),
    context: {
      get: (key: unknown) => store.get(key),
      set: (key: unknown, value: unknown) => {
        store.set(key, value);
      },
    },
  };
}

function makePostRequest(fields: Record<string, string>): Request {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    formData.set(key, value);
  }
  return new Request("http://localhost/events/1/manage/attendees", {
    method: "POST",
    body: formData,
  });
}

// ── loader ────────────────────────────────────────────────────────────────────

describe("attendees loader", () => {
  it("includes registrant email/status details for RSVP tiers", async () => {
    const event = await insertEvent();
    const [tier] = await db
      .insert(registrationTiers)
      .values({
        categoryId: (await db.query.eventSeries.findFirst({
          where: eq(eventSeries.id, event.seriesId!),
        }))!.categoryId!,
        name: "Attendee",
        slug: "attendee",
        isPublic: true,
        requiresApproval: false,
      })
      .returning({ id: registrationTiers.id });

    await insertUser("u2", "attendee@example.com", "Attendee Person");
    await db.insert(registrations).values({
      eventId: event.id,
      tierId: tier.id,
      userId: "u2",
      status: "confirmed",
    });

    const result = await loader(
      await makeArgs({
        eventId: event.id,
        currentUser: { id: "admin1", roles: ["superadmin"] },
      }),
    );

    expect(result.rsvpSections).toHaveLength(1);
    expect(result.rsvpSections[0].registrants).toEqual([
      {
        id: expect.any(Number),
        userId: "u2",
        name: "Attendee Person",
        email: "attendee@example.com",
        status: "confirmed",
        paymentStatus: null,
        paymentId: null,
        paymentMethod: null,
        paymentAmount: null,
        stripePaymentIntentId: null,
        notes: null,
        answers: [],
      },
    ]);
  });

  // A standalone event has no series to reach a category through — it
  // carries its own categoryId, and the page has to resolve RSVP tiers
  // from it.
  it("resolves RSVP tiers from a standalone event's own category", async () => {
    const [category] = await db
      .insert(eventCategories)
      .values({ name: "Workshop", slug: "workshop" })
      .returning({ id: eventCategories.id });
    await db.insert(registrationTiers).values({
      categoryId: category.id,
      name: "Attendee",
      slug: "attendee",
      isPublic: true,
      requiresApproval: false,
    });
    const [event] = await db
      .insert(events)
      .values({
        categoryId: category.id,
        originalDate: "2026-06-13",
        ...eventTimes({
          date: "2026-06-13",
          startTime: "19:00:00",
          endTime: "21:00:00",
        }),
        title: "Songwriter Meetup",
      })
      .returning();

    const result = await loader(
      await makeArgs({
        eventId: event.id,
        currentUser: { id: "admin1", roles: ["superadmin"] },
      }),
    );

    expect(result.rsvpSections.map((s) => s.label)).toStrictEqual(["Attendee"]);
  });

  // The only admin surface a standalone event has at all — it has no
  // series, so /admin/events/series (which only ever reaches series-backed
  // events) can't show its pending applications the way it does for a
  // series. This page has to.
  it("surfaces a standalone event's pending application, with its tier's capacity", async () => {
    const [category] = await db
      .insert(eventCategories)
      .values({ name: "Open Mic", slug: "open-mic" })
      .returning({ id: eventCategories.id });
    const [tier] = await db
      .insert(registrationTiers)
      .values({
        categoryId: category.id,
        name: "Performer",
        slug: "performer",
        isPublic: true,
        requiresApproval: true,
      })
      .returning({ id: registrationTiers.id });
    const [event] = await db
      .insert(events)
      .values({
        categoryId: category.id,
        originalDate: "2026-06-13",
        ...eventTimes({
          date: "2026-06-13",
          startTime: "19:00:00",
          endTime: "21:00:00",
        }),
        title: "Standalone Open Mic",
      })
      .returning();
    await insertUser("u2", "applicant@example.com", "Applicant Person");
    const [req] = await db
      .insert(registrationRequests)
      .values({
        eventId: event.id,
        tierId: tier.id,
        userId: "u2",
        status: "pending",
        additionalInfo: { answers: {} },
      })
      .returning();

    const result = await loader(
      await makeArgs({
        eventId: event.id,
        currentUser: { id: "admin1", roles: ["superadmin"] },
      }),
    );

    expect(result.requests).toEqual([
      expect.objectContaining({
        id: req.id,
        tierId: tier.id,
        status: "pending",
      }),
    ]);
    expect(result.tierCapacities[tier.id]).toEqual({ max: null, count: 0 });
  });

  it("includes each approval tier's own fields for the manual add-to-roster form", async () => {
    const event = await insertEvent();
    const series = (await db.query.eventSeries.findFirst({
      where: eq(eventSeries.id, event.seriesId!),
    }))!;
    const [tier] = await db
      .insert(registrationTiers)
      .values({
        categoryId: series.categoryId!,
        name: "Performer",
        slug: "performer",
        isPublic: true,
        requiresApproval: true,
      })
      .returning({ id: registrationTiers.id });
    await db.insert(eventTierFields).values({
      eventId: event.id,
      tierId: tier.id,
      slug: "artistName",
      label: "Artist Name",
      role: "name",
    });
    await db
      .insert(eventTierSettings)
      .values({ eventId: event.id, tierId: tier.id, capacity: 0 });

    const result = await loader(
      await makeArgs({
        eventId: event.id,
        currentUser: { id: "admin1", roles: ["superadmin"] },
      }),
    );

    expect(result.addToRosterTiers).toEqual([
      expect.objectContaining({
        tierId: tier.id,
        fields: [expect.objectContaining({ slug: "artistName" })],
        isFull: true,
      }),
    ]);
  });
});

// ── action: approveRequest / rejectRequest ────────────────────────────────────

describe("attendees action — approveRequest / rejectRequest", () => {
  async function insertPendingApplication() {
    const [category] = await db
      .insert(eventCategories)
      .values({ name: "Open Mic", slug: "open-mic-actions" })
      .returning({ id: eventCategories.id });
    const [tier] = await db
      .insert(registrationTiers)
      .values({
        categoryId: category.id,
        name: "Performer",
        slug: "performer",
        isPublic: true,
        requiresApproval: true,
      })
      .returning({ id: registrationTiers.id });
    const [event] = await db
      .insert(events)
      .values({
        categoryId: category.id,
        originalDate: "2026-06-13",
        ...eventTimes({
          date: "2026-06-13",
          startTime: "19:00:00",
          endTime: "21:00:00",
        }),
        title: "Standalone Open Mic",
      })
      .returning();
    await insertUser("u2", "applicant@example.com", "Applicant Person");
    const [req] = await db
      .insert(registrationRequests)
      .values({
        eventId: event.id,
        tierId: tier.id,
        userId: "u2",
        status: "pending",
        additionalInfo: { answers: {} },
      })
      .returning();
    return { event, tier, requestId: req.id };
  }

  it("approves a pending application, creating a confirmed registration", async () => {
    const { event, tier, requestId } = await insertPendingApplication();

    const result = await action(
      await makeArgs({
        eventId: event.id,
        currentUser: { id: "admin1", roles: ["superadmin"] },
        request: makePostRequest({
          _action: "approveRequest",
          requestId: String(requestId),
        }),
      }),
    );

    expect(result).toEqual({ ok: true });
    const updatedRequest = await db.query.registrationRequests.findFirst({
      where: eq(registrationRequests.id, requestId),
    });
    expect(updatedRequest?.status).toBe("accepted");
    const registration = await db.query.registrations.findFirst({
      where: and(
        eq(registrations.eventId, event.id),
        eq(registrations.tierId, tier.id),
      ),
    });
    expect(registration).toMatchObject({
      userId: "u2",
      status: "confirmed",
    });
  });

  it("rejects a pending application without creating a registration", async () => {
    const { event, requestId } = await insertPendingApplication();

    const result = await action(
      await makeArgs({
        eventId: event.id,
        currentUser: { id: "admin1", roles: ["superadmin"] },
        request: makePostRequest({
          _action: "rejectRequest",
          requestId: String(requestId),
        }),
      }),
    );

    expect(result).toEqual({ ok: true });
    const updatedRequest = await db.query.registrationRequests.findFirst({
      where: eq(registrationRequests.id, requestId),
    });
    expect(updatedRequest?.status).toBe("rejected");
    const registrations_ = await db
      .select()
      .from(registrations)
      .where(eq(registrations.eventId, event.id));
    expect(registrations_).toHaveLength(0);
  });

  // #181 — a plain host shouldn't be able to review applications for a
  // category that requires the separate review permission, even though
  // manage-layout.tsx's middleware lets them reach this page at all.
  async function insertPendingApplicationForHost(
    hostReviewDefault: "allowed" | "restricted",
  ) {
    const [category] = await db
      .insert(eventCategories)
      .values({
        name: "Showcase",
        slug: `showcase-${hostReviewDefault}`,
        hostReviewDefault,
      })
      .returning({ id: eventCategories.id });
    const [tier] = await db
      .insert(registrationTiers)
      .values({
        categoryId: category.id,
        name: "Performer",
        slug: "performer",
        isPublic: true,
        requiresApproval: true,
      })
      .returning({ id: registrationTiers.id });
    const [event] = await db
      .insert(events)
      .values({
        categoryId: category.id,
        originalDate: "2026-06-13",
        ...eventTimes({
          date: "2026-06-13",
          startTime: "19:00:00",
          endTime: "21:00:00",
        }),
        title: "Standalone Showcase",
      })
      .returning();
    await insertUser("host1", "host1@example.com", "Host Person");
    await addEventHostByEmail(event.id, "host1@example.com");
    await insertUser("u2", "applicant@example.com", "Applicant Person");
    const [req] = await db
      .insert(registrationRequests)
      .values({
        eventId: event.id,
        tierId: tier.id,
        userId: "u2",
        status: "pending",
        additionalInfo: { answers: {} },
      })
      .returning();
    return { event, requestId: req.id };
  }

  it("denies approveRequest for a host of a review-restricted category", async () => {
    const { event, requestId } =
      await insertPendingApplicationForHost("restricted");

    await expect(
      action(
        await makeArgs({
          eventId: event.id,
          currentUser: { id: "host1", roles: [] },
          request: makePostRequest({
            _action: "approveRequest",
            requestId: String(requestId),
          }),
        }),
      ),
    ).rejects.toMatchObject({ status: 403 });

    const updatedRequest = await db.query.registrationRequests.findFirst({
      where: eq(registrationRequests.id, requestId),
    });
    expect(updatedRequest?.status).toBe("pending");
  });

  it("denies rejectRequest for a host of a review-restricted category", async () => {
    const { event, requestId } =
      await insertPendingApplicationForHost("restricted");

    await expect(
      action(
        await makeArgs({
          eventId: event.id,
          currentUser: { id: "host1", roles: [] },
          request: makePostRequest({
            _action: "rejectRequest",
            requestId: String(requestId),
          }),
        }),
      ),
    ).rejects.toMatchObject({ status: 403 });

    const updatedRequest = await db.query.registrationRequests.findFirst({
      where: eq(registrationRequests.id, requestId),
    });
    expect(updatedRequest?.status).toBe("pending");
  });

  it("allows approveRequest for a host of a review-allowed category", async () => {
    const { event, requestId } =
      await insertPendingApplicationForHost("allowed");

    const result = await action(
      await makeArgs({
        eventId: event.id,
        currentUser: { id: "host1", roles: [] },
        request: makePostRequest({
          _action: "approveRequest",
          requestId: String(requestId),
        }),
      }),
    );

    expect(result).toEqual({ ok: true });
  });
});

// ── action: addToRoster ───────────────────────────────────────────────────────

describe("attendees action — addToRoster", () => {
  async function insertEventWithApprovalTier(capacity: number | null = null) {
    const event = await insertEvent();
    const series = (await db.query.eventSeries.findFirst({
      where: eq(eventSeries.id, event.seriesId!),
    }))!;
    const [tier] = await db
      .insert(registrationTiers)
      .values({
        categoryId: series.categoryId!,
        name: "Performer",
        slug: "performer",
        isPublic: true,
        requiresApproval: true,
      })
      .returning({ id: registrationTiers.id });
    await db.insert(eventTierFields).values({
      eventId: event.id,
      tierId: tier.id,
      slug: "artistName",
      label: "Artist Name",
      role: "name",
    });
    if (capacity !== null) {
      await db.insert(eventTierSettings).values({
        eventId: event.id,
        tierId: tier.id,
        capacity,
      });
    }
    return { event, tierId: tier.id };
  }

  it("adds a manual roster entry with the tier's own fields", async () => {
    const { event, tierId } = await insertEventWithApprovalTier();
    await insertUser("performer1", "performer@example.com", "Performer One");

    const result = await action(
      await makeArgs({
        eventId: event.id,
        currentUser: { id: "admin1", roles: ["superadmin"] },
        request: makePostRequest({
          _action: "addToRoster",
          tierId: String(tierId),
          userId: "performer1",
          artistName: "The Band",
          notes: "Late addition",
        }),
      }),
    );

    expect(result).toEqual({ ok: true });
    const registration = await db.query.registrations.findFirst({
      where: and(
        eq(registrations.eventId, event.id),
        eq(registrations.tierId, tierId),
      ),
    });
    expect(registration).toMatchObject({
      status: "confirmed",
      userId: "performer1",
    });
    const req = await db.query.registrationRequests.findFirst({
      where: eq(registrationRequests.id, registration!.requestId!),
    });
    expect(req?.additionalInfo).toMatchObject({
      answers: { artistName: "The Band" },
    });
  });

  it("requires choosing a member to add", async () => {
    const { event, tierId } = await insertEventWithApprovalTier();

    const result = await action(
      await makeArgs({
        eventId: event.id,
        currentUser: { id: "admin1", roles: ["superadmin"] },
        request: makePostRequest({
          _action: "addToRoster",
          tierId: String(tierId),
          artistName: "The Band",
        }),
      }),
    );

    expect(result).toEqual({ error: "Choose a member to add" });
    expect(await db.select().from(registrations)).toHaveLength(0);
  });

  // tierId comes from the client, so a tier from some unrelated category
  // must not be writable through this event's page (same reasoning as
  // registration.test.ts's setTierCapacity/addEventTierField tests).
  it("rejects a tier that isn't part of this event's category", async () => {
    const { event } = await insertEventWithApprovalTier();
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
        requiresApproval: true,
      })
      .returning({ id: registrationTiers.id });

    const result = await action(
      await makeArgs({
        eventId: event.id,
        currentUser: { id: "admin1", roles: ["superadmin"] },
        request: makePostRequest({
          _action: "addToRoster",
          tierId: String(foreignTier.id),
        }),
      }),
    );

    expect(result).toEqual({
      error: "That registration tier isn't part of this event",
    });
  });

  it("refuses to add past the tier's effective capacity", async () => {
    const { event, tierId } = await insertEventWithApprovalTier(0);
    await insertUser("performer1", "performer@example.com", "Performer One");

    const result = await action(
      await makeArgs({
        eventId: event.id,
        currentUser: { id: "admin1", roles: ["superadmin"] },
        request: makePostRequest({
          _action: "addToRoster",
          tierId: String(tierId),
          userId: "performer1",
          artistName: "The Band",
        }),
      }),
    );

    expect(result).toEqual({ error: "Roster is full" });
  });
});

// ── action: removeFromRoster ───────────────────────────────────────────────────

describe("attendees action — removeFromRoster", () => {
  it("removes a confirmed roster entry", async () => {
    const event = await insertEvent();
    const series = (await db.query.eventSeries.findFirst({
      where: eq(eventSeries.id, event.seriesId!),
    }))!;
    const [tier] = await db
      .insert(registrationTiers)
      .values({
        categoryId: series.categoryId!,
        name: "Attendee",
        slug: "attendee",
      })
      .returning({ id: registrationTiers.id });
    const [registration] = await db
      .insert(registrations)
      .values({
        eventId: event.id,
        tierId: tier.id,
        userId: await insertTestUser(),
        status: "confirmed",
      })
      .returning({ id: registrations.id });

    const result = await action(
      await makeArgs({
        eventId: event.id,
        currentUser: { id: "admin1", roles: ["superadmin"] },
        request: makePostRequest({
          _action: "removeFromRoster",
          rosterEntryId: String(registration.id),
        }),
      }),
    );

    expect(result).toEqual({ ok: true });
    const remaining = await db.query.registrations.findFirst({
      where: eq(registrations.id, registration.id),
    });
    expect(remaining).toBeUndefined();
  });

  // The roster entry id comes from the client — it must belong to *this*
  // route's own event, not just any event the caller happens to manage
  // (same reasoning as approveRequest's per-request canReviewApplication
  // check above, #181).
  it("throws 403 for a roster entry belonging to a different event", async () => {
    const event = await insertEvent();
    // Same series as `event` (insertEvent() creates its own category+series
    // each call) — a second, separate event is enough to prove the
    // ownership check, without needing a distinct category.
    const [otherEvent] = await db
      .insert(events)
      .values({
        seriesId: event.seriesId,
        originalDate: "2026-06-20",
        ...eventTimes({
          date: "2026-06-20",
          startTime: "19:00:00",
          endTime: "21:00:00",
        }),
        status: "scheduled",
      })
      .returning();
    const series = (await db.query.eventSeries.findFirst({
      where: eq(eventSeries.id, otherEvent.seriesId!),
    }))!;
    const [tier] = await db
      .insert(registrationTiers)
      .values({
        categoryId: series.categoryId!,
        name: "Attendee",
        slug: "attendee",
      })
      .returning({ id: registrationTiers.id });
    const [registration] = await db
      .insert(registrations)
      .values({
        eventId: otherEvent.id,
        tierId: tier.id,
        userId: await insertTestUser(),
        status: "confirmed",
      })
      .returning({ id: registrations.id });

    await expect(
      action(
        await makeArgs({
          eventId: event.id,
          currentUser: { id: "admin1", roles: ["superadmin"] },
          request: makePostRequest({
            _action: "removeFromRoster",
            rosterEntryId: String(registration.id),
          }),
        }),
      ),
    ).rejects.toMatchObject({ status: 403 });

    const stillThere = await db.query.registrations.findFirst({
      where: eq(registrations.id, registration.id),
    });
    expect(stillThere).toBeDefined();
  });
});

// ── action: unknown _action ───────────────────────────────────────────────────

describe("attendees action — unknown _action", () => {
  it("throws a 400 response", async () => {
    const event = await insertEvent();

    await expect(
      action(
        await makeArgs({
          eventId: event.id,
          currentUser: { id: "admin1", roles: ["superadmin"] },
          request: makePostRequest({ _action: "bogus" }),
        }),
      ),
    ).rejects.toMatchObject({ status: 400 });
  });
});

// ── action: registerMember / cancelRegistration (#369) ────────────────────────

describe("attendees action — registerMember", () => {
  async function insertEventWithRsvpTier(
    settings: { capacity?: number; price?: number } = {},
  ) {
    const event = await insertEvent();
    const series = (await db.query.eventSeries.findFirst({
      where: eq(eventSeries.id, event.seriesId!),
    }))!;
    const [tier] = await db
      .insert(registrationTiers)
      .values({
        categoryId: series.categoryId!,
        name: "Attendee",
        slug: "attendee",
        isPublic: true,
        requiresApproval: false,
      })
      .returning({ id: registrationTiers.id });
    if (settings.capacity !== undefined || settings.price !== undefined) {
      await db.insert(eventTierSettings).values({
        eventId: event.id,
        tierId: tier.id,
        capacity: settings.capacity,
        price: settings.price,
      });
    }
    return { event, tierId: tier.id };
  }

  async function register(
    eventId: number,
    fields: Record<string, string>,
    currentUser = { id: "admin1", roles: ["superadmin"] },
  ) {
    return action(
      await makeArgs({
        eventId,
        currentUser,
        request: makePostRequest({ _action: "registerMember", ...fields }),
      }),
    );
  }

  beforeEach(() => {
    vi.mocked(sendRsvpConfirmation).mockClear();
    vi.mocked(sendRsvpCancellation).mockClear();
  });

  it("registers the member and records the cash payment without touching Stripe", async () => {
    const { event, tierId } = await insertEventWithRsvpTier({ price: 2000 });
    await insertUser("admin1", "admin@example.com", "Admin");
    await insertUser("member1", "member@example.com", "Mem Ber");

    const result = await register(event.id, {
      tierId: String(tierId),
      userId: "member1",
      amount: "20.00",
      method: "cash",
    });

    expect(result).toEqual({ ok: true });
    const registration = await db.query.registrations.findFirst({
      where: eq(registrations.userId, "member1"),
    });
    expect(registration).toMatchObject({ status: "confirmed", tierId });
    const payment = await db.query.payments.findFirst({
      where: eq(payments.registrationId, registration!.id),
    });
    expect(payment).toMatchObject({
      method: "cash",
      amount: 2000,
      status: "succeeded",
      stripePaymentIntentId: null,
      recordedByUserId: "admin1",
    });
    expect(sendRsvpConfirmation).toHaveBeenCalledOnce();
  });

  it("registers without a payment row when nothing was paid", async () => {
    const { event, tierId } = await insertEventWithRsvpTier();
    await insertUser("member1", "member@example.com");

    const result = await register(event.id, {
      tierId: String(tierId),
      userId: "member1",
      amount: "",
    });

    expect(result).toEqual({ ok: true });
    expect(await db.select().from(payments)).toHaveLength(0);
  });

  it("requires a payment method when money was received", async () => {
    const { event, tierId } = await insertEventWithRsvpTier();
    await insertUser("member1", "member@example.com");

    const result = await register(event.id, {
      tierId: String(tierId),
      userId: "member1",
      amount: "20",
    });

    expect(result).toEqual({ error: "Choose how the payment was received" });
  });

  it("rejects a tier that isn't one of the event's plain RSVP tiers", async () => {
    const event = await insertEvent();
    const series = (await db.query.eventSeries.findFirst({
      where: eq(eventSeries.id, event.seriesId!),
    }))!;
    const [approvalTier] = await db
      .insert(registrationTiers)
      .values({
        categoryId: series.categoryId!,
        name: "Performer",
        slug: "performer",
        isPublic: true,
        requiresApproval: true,
      })
      .returning({ id: registrationTiers.id });
    await insertUser("member1", "member@example.com");

    const result = await register(event.id, {
      tierId: String(approvalTier.id),
      userId: "member1",
    });

    expect(result).toEqual({
      error: "That registration tier isn't part of this event",
    });
  });

  it("blocks a full tier unless the organizer overrides capacity", async () => {
    const { event, tierId } = await insertEventWithRsvpTier({ capacity: 1 });
    await insertUser("first", "first@example.com");
    await insertUser("second", "second@example.com");
    await register(event.id, { tierId: String(tierId), userId: "first" });

    const blocked = await register(event.id, {
      tierId: String(tierId),
      userId: "second",
    });
    expect(blocked).toMatchObject({ error: expect.stringContaining("full") });

    const overridden = await register(event.id, {
      tierId: String(tierId),
      userId: "second",
      overrideCapacity: "on",
    });
    expect(overridden).toEqual({ ok: true });
  });

  it("refuses to register someone who is already registered", async () => {
    const { event, tierId } = await insertEventWithRsvpTier();
    await insertUser("member1", "member@example.com", "Mem Ber");
    await register(event.id, { tierId: String(tierId), userId: "member1" });

    const result = await register(event.id, {
      tierId: String(tierId),
      userId: "member1",
    });

    expect(result).toEqual({
      error: "Mem Ber is already registered for this tier",
    });
  });
});

describe("attendees action — cancelRegistration", () => {
  async function registerWithCash() {
    const event = await insertEvent();
    const series = (await db.query.eventSeries.findFirst({
      where: eq(eventSeries.id, event.seriesId!),
    }))!;
    const [tier] = await db
      .insert(registrationTiers)
      .values({
        categoryId: series.categoryId!,
        name: "Attendee",
        slug: "attendee",
        isPublic: true,
        requiresApproval: false,
      })
      .returning({ id: registrationTiers.id });
    await insertUser("admin1", "admin@example.com", "Admin");
    await insertUser("member1", "member@example.com");
    const [registration] = await db
      .insert(registrations)
      .values({
        eventId: event.id,
        tierId: tier.id,
        userId: "member1",
        status: "confirmed",
      })
      .returning({ id: registrations.id });
    await db.insert(payments).values({
      registrationId: registration.id,
      method: "cash",
      amount: 2000,
      status: "succeeded",
      recordedByUserId: "admin1",
    });
    return { event, registrationId: registration.id };
  }

  it("cancels a cash-paid registration without a Stripe refund and emails the member", async () => {
    const { event, registrationId } = await registerWithCash();

    const result = await action(
      await makeArgs({
        eventId: event.id,
        currentUser: { id: "admin1", roles: ["superadmin"] },
        request: makePostRequest({
          _action: "cancelRegistration",
          registrationId: String(registrationId),
        }),
      }),
    );

    expect(result).toEqual({ ok: true });
    const registration = await db.query.registrations.findFirst({
      where: eq(registrations.id, registrationId),
    });
    expect(registration?.status).toBe("cancelled");
    expect(sendRsvpCancellation).toHaveBeenCalledOnce();
  });

  it("won't cancel a registration that belongs to a different event", async () => {
    const { registrationId } = await registerWithCash();
    const otherEvent = await insertEvent();

    const result = await action(
      await makeArgs({
        eventId: otherEvent.id,
        currentUser: { id: "admin1", roles: ["superadmin"] },
        request: makePostRequest({
          _action: "cancelRegistration",
          registrationId: String(registrationId),
        }),
      }),
    );

    expect(result).toEqual({
      error: "That registration isn't part of this event",
    });
    const registration = await db.query.registrations.findFirst({
      where: eq(registrations.id, registrationId),
    });
    expect(registration?.status).toBe("confirmed");
  });
});

// ── action: updateRegistration (#369) ─────────────────────────────────────────

describe("attendees action — updateRegistration", () => {
  async function insertRegistered(
    opts: {
      payment?: Partial<typeof payments.$inferInsert>;
      required?: boolean;
    } = {},
  ) {
    const event = await insertEvent();
    const series = (await db.query.eventSeries.findFirst({
      where: eq(eventSeries.id, event.seriesId!),
    }))!;
    const [tier] = await db
      .insert(registrationTiers)
      .values({
        categoryId: series.categoryId!,
        name: "Attendee",
        slug: "attendee",
        isPublic: true,
        requiresApproval: false,
      })
      .returning({ id: registrationTiers.id });
    await db.insert(eventTierFields).values({
      eventId: event.id,
      tierId: tier.id,
      slug: "dietary",
      label: "Dietary restrictions",
      required: opts.required ?? false,
    });
    await insertUser("admin1", "admin@example.com", "Admin");
    await insertUser("member1", "member@example.com", "Mem Ber");
    const [registration] = await db
      .insert(registrations)
      .values({
        eventId: event.id,
        tierId: tier.id,
        userId: "member1",
        status: "confirmed",
        notes: "old note",
        additionalInfo: { answers: { dietary: "none" } },
      })
      .returning({ id: registrations.id });
    if (opts.payment) {
      await db.insert(payments).values({
        registrationId: registration.id,
        amount: 2000,
        status: "succeeded",
        ...opts.payment,
      });
    }
    return { event, registrationId: registration.id };
  }

  async function update(
    eventId: number,
    registrationId: number,
    fields: Record<string, string>,
  ) {
    return action(
      await makeArgs({
        eventId,
        currentUser: { id: "admin1", roles: ["superadmin"] },
        request: makePostRequest({
          _action: "updateRegistration",
          registrationId: String(registrationId),
          ...fields,
        }),
      }),
    );
  }

  it("updates the notes and answers", async () => {
    const { event, registrationId } = await insertRegistered();

    const result = await update(event.id, registrationId, {
      notes: "new note",
      "answer:dietary": "vegan",
      "answer:notATierField": "ignored",
    });

    expect(result).toEqual({ ok: true });
    const registration = await db.query.registrations.findFirst({
      where: eq(registrations.id, registrationId),
    });
    expect(registration?.notes).toBe("new note");
    expect(registration?.additionalInfo).toEqual({
      answers: { dietary: "vegan" },
    });
  });

  it("enforces the tier's required questions", async () => {
    const { event, registrationId } = await insertRegistered({
      required: true,
    });

    const result = await update(event.id, registrationId, {
      "answer:dietary": "  ",
    });

    expect(result).toEqual({ error: "Dietary restrictions is required" });
  });

  it("corrects a manually recorded payment", async () => {
    const { event, registrationId } = await insertRegistered({
      payment: { method: "cash", recordedByUserId: "admin1" },
    });

    await update(event.id, registrationId, {
      paymentEditable: "1",
      amount: "15.50",
      method: "check",
      status: "refunded",
    });

    const payment = await db.query.payments.findFirst({
      where: eq(payments.registrationId, registrationId),
    });
    expect(payment).toMatchObject({
      method: "check",
      amount: 1550,
      status: "refunded",
      refundedAmount: 1550,
    });
  });

  it("records a payment on a registration that had none", async () => {
    const { event, registrationId } = await insertRegistered();

    await update(event.id, registrationId, {
      paymentEditable: "1",
      amount: "20",
      method: "cash",
      status: "succeeded",
    });

    const payment = await db.query.payments.findFirst({
      where: eq(payments.registrationId, registrationId),
    });
    expect(payment).toMatchObject({
      method: "cash",
      amount: 2000,
      status: "succeeded",
      stripePaymentIntentId: null,
      recordedByUserId: "admin1",
    });
  });

  it("removes a manual payment record when the amount is cleared", async () => {
    const { event, registrationId } = await insertRegistered({
      payment: { method: "cash", recordedByUserId: "admin1" },
    });

    await update(event.id, registrationId, {
      paymentEditable: "1",
      amount: "",
      method: "cash",
      status: "succeeded",
    });

    expect(await db.select().from(payments)).toHaveLength(0);
  });

  it("leaves a Stripe payment untouched and refuses to edit it", async () => {
    const { event, registrationId } = await insertRegistered({
      payment: { method: "stripe", stripePaymentIntentId: "pi_123" },
    });

    // The form sends no payment fields for a Stripe payment.
    const ok = await update(event.id, registrationId, { notes: "n" });
    expect(ok).toEqual({ ok: true });

    // A crafted request that tries to change it anyway is refused.
    const refused = await update(event.id, registrationId, {
      paymentEditable: "1",
      amount: "1",
      method: "cash",
      status: "succeeded",
    });
    expect(refused).toEqual({
      error:
        "This was paid through Stripe, so its payment can't be edited here",
    });
    const payment = await db.query.payments.findFirst({
      where: eq(payments.registrationId, registrationId),
    });
    expect(payment).toMatchObject({
      amount: 2000,
      stripePaymentIntentId: "pi_123",
    });
  });

  it("won't edit a registration from a different event", async () => {
    const { registrationId } = await insertRegistered();
    const otherEvent = await insertEvent();

    const result = await update(otherEvent.id, registrationId, { notes: "x" });

    expect(result).toEqual({
      error: "That registration isn't part of this event",
    });
  });
});
