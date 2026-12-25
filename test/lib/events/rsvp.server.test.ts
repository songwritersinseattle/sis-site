import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
  vi,
} from "vitest";
import { and, eq } from "drizzle-orm";
import {
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  stubDbTransactions,
  db,
  insertCredentialAccount,
} from "~/test/db";
import {
  cancelAllRegistrationsForEvent,
  cancelPendingPaymentRegistration,
  cancelRsvp,
  createAttendeeRsvp,
  getAllConfirmedAttendees,
  getConfirmedAttendees,
  getEventRegistrants,
  getUserCalendarEvents,
  getUserPendingRequestsWithEvents,
  getUserRegistrationsWithEvents,
  updateRsvpAnswers,
} from "~/lib/events/rsvp.server";
import {
  eventCategories,
  eventSeries,
  eventTierFields,
  eventTierSettings,
  events,
  payments,
  registrationRequests,
  registrationTiers,
  registrations,
  user,
} from "~/lib/db/schema";
import { eventTimes } from "~/test/events";
import { defineAbilitiesFor } from "~/lib/abilities";

// What a signed-in member with no special roles may do, as the code under test
// is handed it by the route.
const memberAbility = (id: string) => defineAbilitiesFor({ id, roles: [] });

let paymentIntentCounter = 0;
const cancelPaymentIntent = vi.fn<() => Promise<object>>(async () => ({}));
const createRefund = vi.fn<() => Promise<{ id: string }>>(async () => ({
  id: "re_test_1",
}));
const createPaymentIntent = vi.fn<
  () => Promise<{
    id: string;
    client_secret: string;
    status: string;
  }>
>(async () => ({
  id: `pi_test_${++paymentIntentCounter}`,
  client_secret: `secret_${paymentIntentCounter}`,
  status: "succeeded",
}));
vi.mock("~/lib/stripe.server", () => ({
  getStripeClient: () => ({
    paymentIntents: {
      create: createPaymentIntent,
      cancel: cancelPaymentIntent,
    },
    refunds: {
      create: createRefund,
    },
  }),
}));

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
beforeEach(() => {
  cancelPaymentIntent.mockClear();
  createRefund.mockClear();
  createPaymentIntent.mockClear();
});
afterEach(rollbackDb);

async function insertUser(id = "u1") {
  await db
    .insert(user)
    .values({ id, name: "Alice", email: `${id}@example.com` });
  return id;
}

async function insertEvent(opts: {
  seriesId?: number | null;
  categoryId?: number | null;
  date?: string;
  status?: "scheduled" | "cancelled" | "rescheduled";
  onlineUrl?: string;
}) {
  const [event] = await db
    .insert(events)
    .values({
      seriesId: opts.seriesId ?? null,
      categoryId: opts.categoryId ?? null,
      originalDate: opts.date ?? "2026-06-13",
      ...eventTimes({
        date: opts.date ?? "2026-06-13",
        startTime: "19:00:00",
        endTime: "21:00:00",
      }),
      status: opts.status ?? "scheduled",
      title: "Standalone Event",
      onlineUrl: opts.onlineUrl ?? null,
    })
    .returning({ id: events.id });
  return event.id;
}

async function insertCategoryAndTier(tierName = "Attendee") {
  const [category] = await db
    .insert(eventCategories)
    .values({ name: "Open Mic", slug: "open-mic", color: "#c43d00" })
    .returning({ id: eventCategories.id });
  const [tier] = await db
    .insert(registrationTiers)
    .values({
      categoryId: category.id,
      name: tierName,
      slug: tierName.toLowerCase(),
      sortOrder: 0,
    })
    .returning({ id: registrationTiers.id });
  return { categoryId: category.id, tierId: tier.id };
}

describe("getUserRegistrationsWithEvents", () => {
  it("returns a registration with its event/tier info resolved", async () => {
    const userId = await insertUser();
    const { categoryId, tierId } = await insertCategoryAndTier();
    const eventId = await insertEvent({ categoryId, date: "2026-06-13" });
    await db
      .insert(registrations)
      .values({ eventId, tierId, userId, status: "confirmed" });

    const result = await getUserRegistrationsWithEvents(userId);

    expect(result).toEqual([
      expect.objectContaining({
        eventId,
        title: "Standalone Event",
        date: "2026-06-13",
        tierName: "Attendee",
        status: "confirmed",
        eventStatus: "scheduled",
        categoryName: "Open Mic",
        categoryColor: "#c43d00",
      }),
    ]);
  });

  it("resolves the title from the series when the event has none of its own", async () => {
    const userId = await insertUser();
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
    const [series] = await db
      .insert(eventSeries)
      .values({
        name: "Couth Buzzard Showcase",
        categoryId: category.id,
        startTime: "19:00:00",
        endTime: "21:00:00",
      })
      .returning({ id: eventSeries.id });
    const [event] = await db
      .insert(events)
      .values({
        seriesId: series.id,
        originalDate: "2026-06-13",
        ...eventTimes({
          date: "2026-06-13",
          startTime: "19:00:00",
          endTime: "21:00:00",
        }),
      })
      .returning({ id: events.id });
    await db.insert(registrations).values({
      eventId: event.id,
      tierId: tier.id,
      userId,
      status: "waitlisted",
    });

    const result = await getUserRegistrationsWithEvents(userId);

    expect(result).toEqual([
      expect.objectContaining({
        title: "Couth Buzzard Showcase",
        status: "waitlisted",
      }),
    ]);
  });

  it("does not return another user's registrations", async () => {
    const userId = await insertUser("u1");
    const otherUserId = await insertUser("u2");
    const { categoryId, tierId } = await insertCategoryAndTier();
    const eventId = await insertEvent({ categoryId });
    await db
      .insert(registrations)
      .values({ eventId, tierId, userId: otherUserId, status: "confirmed" });

    const result = await getUserRegistrationsWithEvents(userId);

    expect(result).toEqual([]);
  });
});

describe("getUserPendingRequestsWithEvents", () => {
  it("returns only pending requests, not accepted/rejected/withdrawn ones", async () => {
    const userId = await insertUser();
    const { categoryId, tierId } = await insertCategoryAndTier("Performer");
    const pendingEventId = await insertEvent({
      categoryId,
      date: "2026-07-01",
    });
    const acceptedEventId = await insertEvent({
      categoryId,
      date: "2026-07-08",
    });
    const rejectedEventId = await insertEvent({
      categoryId,
      date: "2026-07-15",
    });

    await db.insert(registrationRequests).values([
      { eventId: pendingEventId, tierId, userId, status: "pending" },
      { eventId: acceptedEventId, tierId, userId, status: "accepted" },
      { eventId: rejectedEventId, tierId, userId, status: "rejected" },
    ]);

    const result = await getUserPendingRequestsWithEvents(userId);

    expect(result).toEqual([
      expect.objectContaining({
        eventId: pendingEventId,
        tierName: "Performer",
        categoryName: "Open Mic",
        categoryColor: "#c43d00",
      }),
    ]);
  });
});

describe("getUserCalendarEvents", () => {
  it("returns active registrations with raw event fields for building an ics feed", async () => {
    const userId = await insertUser();
    const { categoryId, tierId } = await insertCategoryAndTier();
    const eventId = await insertEvent({ categoryId, date: "2026-06-13" });
    const [registration] = await db
      .insert(registrations)
      .values({ eventId, tierId, userId, status: "confirmed" })
      .returning({ id: registrations.id });

    const result = await getUserCalendarEvents(userId);

    expect(result).toEqual([
      {
        registrationId: registration.id,
        eventId,
        title: "Standalone Event",
        // 7-9pm Pacific on June 13, as UTC instants.
        startsAt: new Date("2026-06-14T02:00:00Z"),
        endsAt: new Date("2026-06-14T04:00:00Z"),
        location: null,
        onlineDetails: null,
      },
    ]);
  });

  it("only includes the join link for confirmed registrations", async () => {
    const userId = await insertUser();
    const { categoryId, tierId } = await insertCategoryAndTier();
    const confirmedEventId = await insertEvent({
      categoryId,
      date: "2026-06-13",
      onlineUrl: "https://zoom.us/j/1",
    });
    const waitlistedEventId = await insertEvent({
      categoryId,
      date: "2026-06-20",
      onlineUrl: "https://zoom.us/j/2",
    });
    await db.insert(registrations).values([
      { eventId: confirmedEventId, tierId, userId, status: "confirmed" },
      { eventId: waitlistedEventId, tierId, userId, status: "waitlisted" },
    ]);

    const result = await getUserCalendarEvents(userId);

    expect(
      Object.fromEntries(result.map((r) => [r.eventId, r.onlineDetails])),
    ).toEqual({
      [confirmedEventId]: { url: "https://zoom.us/j/1", instructions: null },
      [waitlistedEventId]: null,
    });
  });

  it("includes waitlisted registrations but excludes cancelled ones", async () => {
    const userId = await insertUser();
    const { categoryId, tierId } = await insertCategoryAndTier();
    const waitlistedEventId = await insertEvent({
      categoryId,
      date: "2026-06-13",
    });
    const cancelledEventId = await insertEvent({
      categoryId,
      date: "2026-06-20",
    });
    await db.insert(registrations).values([
      {
        eventId: waitlistedEventId,
        tierId,
        userId,
        status: "waitlisted",
      },
      {
        eventId: cancelledEventId,
        tierId,
        userId,
        status: "cancelled",
      },
    ]);

    const result = await getUserCalendarEvents(userId);

    expect(result).toEqual([
      expect.objectContaining({ eventId: waitlistedEventId }),
    ]);
  });

  it("does not return another user's registrations", async () => {
    const userId = await insertUser("u1");
    const otherUserId = await insertUser("u2");
    const { categoryId, tierId } = await insertCategoryAndTier();
    const eventId = await insertEvent({ categoryId });
    await db
      .insert(registrations)
      .values({ eventId, tierId, userId: otherUserId, status: "confirmed" });

    const result = await getUserCalendarEvents(userId);

    expect(result).toEqual([]);
  });
});

async function setTierCapacityAndPrice(
  eventId: number,
  tierId: number,
  opts: { capacity?: number | null; price?: number | null },
) {
  await db.insert(eventTierSettings).values({
    eventId,
    tierId,
    capacity: opts.capacity ?? null,
    price: opts.price ?? null,
  });
}

describe("createAttendeeRsvp", () => {
  it("creates an awaiting_payment hold with a future expiresAt for a priced tier", async () => {
    const userId = await insertUser();
    const { categoryId, tierId } = await insertCategoryAndTier();
    const eventId = await insertEvent({ categoryId });
    await setTierCapacityAndPrice(eventId, tierId, { price: 1000 });

    const result = await createAttendeeRsvp(eventId, tierId, userId, null);
    expect(result).toMatchObject({ status: "awaiting_payment" });

    const reg = await db.query.registrations.findFirst({
      where: eq(
        registrations.id,
        (result as { registrationId: number }).registrationId,
      ),
    });
    expect(reg?.status).toBe("awaiting_payment");
    expect(reg?.expiresAt).toBeInstanceOf(Date);
    expect(reg!.expiresAt!.getTime()).toBeGreaterThan(Date.now());
    expect(createPaymentIntent).toHaveBeenCalledWith(
      expect.objectContaining({
        statement_descriptor_suffix: "STANDALONE EVENT",
      }),
    );
  });

  it("waitlists a concurrent claim while a live hold still occupies the last spot", async () => {
    const userA = await insertUser("u1");
    const userB = await insertUser("u2");
    const { categoryId, tierId } = await insertCategoryAndTier();
    const eventId = await insertEvent({ categoryId });
    await setTierCapacityAndPrice(eventId, tierId, {
      capacity: 1,
      price: 1000,
    });

    const first = await createAttendeeRsvp(eventId, tierId, userA, null);
    expect(first).toMatchObject({ status: "awaiting_payment" });

    const second = await createAttendeeRsvp(eventId, tierId, userB, null);
    expect(second).toMatchObject({ status: "waitlisted", requiresCard: true });
  });

  it("does not count an expired hold against capacity", async () => {
    const userA = await insertUser("u1");
    const userB = await insertUser("u2");
    const { categoryId, tierId } = await insertCategoryAndTier();
    const eventId = await insertEvent({ categoryId });
    await setTierCapacityAndPrice(eventId, tierId, {
      capacity: 1,
      price: 1000,
    });
    await db.insert(registrations).values({
      eventId,
      tierId,
      userId: userA,
      status: "awaiting_payment",
      expiresAt: new Date(Date.now() - 60_000),
    });

    const result = await createAttendeeRsvp(eventId, tierId, userB, null);
    expect(result).toMatchObject({ status: "awaiting_payment" });
  });

  it("waitlists once a free tier's confirmed count reaches capacity", async () => {
    const userA = await insertUser("u1");
    const userB = await insertUser("u2");
    const { categoryId, tierId } = await insertCategoryAndTier();
    const eventId = await insertEvent({ categoryId });
    await setTierCapacityAndPrice(eventId, tierId, { capacity: 1 });
    await db
      .insert(registrations)
      .values({ eventId, tierId, userId: userA, status: "confirmed" });

    const result = await createAttendeeRsvp(eventId, tierId, userB, null);
    expect(result).toMatchObject({ status: "waitlisted", requiresCard: false });
  });

  // #174 — the RSVP path's answers to a tier's registrationTierFields, on
  // all three status branches a fresh RSVP can land in.
  it("stores answers on a plain confirmed registration", async () => {
    const userId = await insertUser();
    const { categoryId, tierId } = await insertCategoryAndTier();
    const eventId = await insertEvent({ categoryId });

    const result = await createAttendeeRsvp(eventId, tierId, userId, null, db, {
      dietary: "Vegan",
    });
    expect(result).toEqual({ ok: true });

    const reg = await db.query.registrations.findFirst({
      where: eq(registrations.eventId, eventId),
    });
    expect(reg?.additionalInfo).toEqual({ answers: { dietary: "Vegan" } });
  });

  it("stores answers on a waitlisted registration", async () => {
    const userA = await insertUser("u1");
    const userB = await insertUser("u2");
    const { categoryId, tierId } = await insertCategoryAndTier();
    const eventId = await insertEvent({ categoryId });
    await setTierCapacityAndPrice(eventId, tierId, { capacity: 1 });
    await db
      .insert(registrations)
      .values({ eventId, tierId, userId: userA, status: "confirmed" });

    const result = await createAttendeeRsvp(eventId, tierId, userB, null, db, {
      dietary: "Vegan",
    });
    expect(result).toMatchObject({ status: "waitlisted" });

    const reg = await db.query.registrations.findFirst({
      where: eq(registrations.userId, userB),
    });
    expect(reg?.additionalInfo).toEqual({ answers: { dietary: "Vegan" } });
  });

  it("stores answers on an awaiting_payment hold", async () => {
    const userId = await insertUser();
    const { categoryId, tierId } = await insertCategoryAndTier();
    const eventId = await insertEvent({ categoryId });
    await setTierCapacityAndPrice(eventId, tierId, { price: 1000 });

    const result = await createAttendeeRsvp(eventId, tierId, userId, null, db, {
      dietary: "Vegan",
    });
    expect(result).toMatchObject({ status: "awaiting_payment" });

    const reg = await db.query.registrations.findFirst({
      where: eq(
        registrations.id,
        (result as { registrationId: number }).registrationId,
      ),
    });
    expect(reg?.additionalInfo).toEqual({ answers: { dietary: "Vegan" } });
  });
});

describe("updateRsvpAnswers", () => {
  it("updates the answers on a confirmed registration", async () => {
    const userId = await insertUser();
    const { categoryId, tierId } = await insertCategoryAndTier();
    const eventId = await insertEvent({ categoryId });
    const [reg] = await db
      .insert(registrations)
      .values({
        eventId,
        tierId,
        userId,
        status: "confirmed",
        additionalInfo: { answers: { dietary: "Vegan" } },
      })
      .returning();

    const result = await updateRsvpAnswers(reg.id, memberAbility(userId), {
      dietary: "Gluten-free",
    });
    expect(result).toEqual({ ok: true });

    const updated = await db.query.registrations.findFirst({
      where: eq(registrations.id, reg.id),
    });
    expect(updated?.additionalInfo).toEqual({
      answers: { dietary: "Gluten-free" },
    });
  });

  it("updates the answers on a waitlisted registration", async () => {
    const userId = await insertUser();
    const { categoryId, tierId } = await insertCategoryAndTier();
    const eventId = await insertEvent({ categoryId });
    const [reg] = await db
      .insert(registrations)
      .values({ eventId, tierId, userId, status: "waitlisted" })
      .returning();

    const result = await updateRsvpAnswers(reg.id, memberAbility(userId), {
      dietary: "Gluten-free",
    });
    expect(result).toEqual({ ok: true });
  });

  it("rejects a user who doesn't own the registration", async () => {
    const userId = await insertUser("u1");
    const otherUserId = await insertUser("u2");
    const { categoryId, tierId } = await insertCategoryAndTier();
    const eventId = await insertEvent({ categoryId });
    const [reg] = await db
      .insert(registrations)
      .values({ eventId, tierId, userId, status: "confirmed" })
      .returning();

    const result = await updateRsvpAnswers(reg.id, memberAbility(otherUserId), {
      dietary: "Vegan",
    });
    expect(result).toEqual({ error: "Not authorized" });
  });

  it("rejects editing a cancelled registration", async () => {
    const userId = await insertUser();
    const { categoryId, tierId } = await insertCategoryAndTier();
    const eventId = await insertEvent({ categoryId });
    const [reg] = await db
      .insert(registrations)
      .values({ eventId, tierId, userId, status: "cancelled" })
      .returning();

    const result = await updateRsvpAnswers(reg.id, memberAbility(userId), {
      dietary: "Vegan",
    });
    expect(result).toEqual({ error: "This registration can't be edited" });
  });

  it("returns an error for a nonexistent registration", async () => {
    const result = await updateRsvpAnswers(999999, memberAbility("u1"), {});
    expect(result).toEqual({ error: "Registration not found" });
  });
});

describe("getConfirmedAttendees", () => {
  it("lists only the tier's confirmed registrants, in order, with just id, name and image", async () => {
    const first = await insertUser("u1");
    const second = await insertUser("u2");
    const waitlisted = await insertUser("u3");
    const cancelled = await insertUser("u4");
    const otherTier = await insertUser("u5");
    const { categoryId, tierId } = await insertCategoryAndTier();
    const [other] = await db
      .insert(registrationTiers)
      .values({ categoryId, name: "Guest", slug: "guest", sortOrder: 2 })
      .returning({ id: registrationTiers.id });
    const eventId = await insertEvent({ categoryId });
    for (const [userId, status, tier] of [
      [first, "confirmed", tierId],
      [second, "confirmed", tierId],
      [waitlisted, "waitlisted", tierId],
      [cancelled, "cancelled", tierId],
      [otherTier, "confirmed", other.id],
    ] as const) {
      await db
        .insert(registrations)
        .values({ eventId, tierId: tier, userId, status });
    }

    expect(await getConfirmedAttendees(eventId, tierId, first)).toEqual([
      { id: first, name: "Alice", image: null, profileLinkable: true },
      { id: second, name: "Alice", image: null, profileLinkable: false },
    ]);
  });

  it("flags whose profile page the viewer can open", async () => {
    const viewer = await insertUser("viewer");
    const visible = await insertUser("visible");
    const hidden = await insertUser("hidden");
    await insertCredentialAccount(visible);
    await insertCredentialAccount(hidden);
    await db
      .update(user)
      .set({ profileVisibility: "invisible" })
      .where(eq(user.id, hidden));
    const { categoryId, tierId } = await insertCategoryAndTier();
    const eventId = await insertEvent({ categoryId });
    for (const userId of [visible, hidden]) {
      await db
        .insert(registrations)
        .values({ eventId, tierId, userId, status: "confirmed" });
    }

    const attendees = await getConfirmedAttendees(eventId, tierId, viewer);

    expect(
      Object.fromEntries(attendees.map((a) => [a.id, a.profileLinkable])),
    ).toEqual({ visible: true, hidden: false });
  });
});

describe("getAllConfirmedAttendees", () => {
  it("returns each confirmed person once, even with confirmed registrations in several tiers", async () => {
    const both = await insertUser("u1");
    const single = await insertUser("u2");
    const waitlisted = await insertUser("u3");
    const { categoryId, tierId } = await insertCategoryAndTier();
    const [performer] = await db
      .insert(registrationTiers)
      .values({
        categoryId,
        name: "Performer",
        slug: "performer",
        sortOrder: 1,
      })
      .returning({ id: registrationTiers.id });
    const eventId = await insertEvent({ categoryId });
    await db.insert(registrations).values([
      { eventId, tierId, userId: both, status: "confirmed" },
      { eventId, tierId: performer.id, userId: both, status: "confirmed" },
      { eventId, tierId, userId: single, status: "confirmed" },
      { eventId, tierId, userId: waitlisted, status: "waitlisted" },
    ]);

    const attendees = await getAllConfirmedAttendees(eventId);

    expect(attendees).toHaveLength(2);
    expect(attendees).toEqual(
      expect.arrayContaining([
        { userId: both, name: "Alice", email: "u1@example.com" },
        { userId: single, name: "Alice", email: "u2@example.com" },
      ]),
    );
  });
});

describe("getEventRegistrants", () => {
  it("includes the waitlist but not cancelled registrations, with the latest payment status", async () => {
    const paid = await insertUser("u1");
    const unpaid = await insertUser("u2");
    const cancelled = await insertUser("u3");
    const { categoryId, tierId } = await insertCategoryAndTier();
    const eventId = await insertEvent({ categoryId });
    const [paidReg] = await db
      .insert(registrations)
      .values({ eventId, tierId, userId: paid, status: "confirmed" })
      .returning({ id: registrations.id });
    await db
      .insert(registrations)
      .values({ eventId, tierId, userId: unpaid, status: "waitlisted" });
    await db
      .insert(registrations)
      .values({ eventId, tierId, userId: cancelled, status: "cancelled" });
    // A declined charge followed by a successful retry — the later row wins.
    await db.insert(payments).values([
      {
        registrationId: paidReg.id,
        stripePaymentIntentId: "pi_declined",
        amount: 500,
        status: "failed",
      },
      {
        registrationId: paidReg.id,
        stripePaymentIntentId: "pi_retry",
        amount: 500,
        status: "succeeded",
      },
    ]);

    const registrants = await getEventRegistrants(eventId, tierId);

    expect(registrants).toEqual([
      expect.objectContaining({
        userId: paid,
        email: "u1@example.com",
        status: "confirmed",
        paymentStatus: "succeeded",
      }),
      expect.objectContaining({
        userId: unpaid,
        status: "waitlisted",
        paymentStatus: null,
      }),
    ]);
  });

  it("includes answers to the tier's registrationTierFields (#174)", async () => {
    const userId = await insertUser();
    const { categoryId, tierId } = await insertCategoryAndTier();
    const eventId = await insertEvent({ categoryId });
    await db.insert(eventTierFields).values({
      eventId,
      tierId,
      slug: "dietary",
      sortOrder: 2,
      label: "Dietary restrictions",
      required: false,
    });
    await db.insert(registrations).values({
      eventId,
      tierId,
      userId,
      status: "confirmed",
      additionalInfo: { answers: { dietary: "Vegan" } },
    });

    const registrants = await getEventRegistrants(eventId, tierId);
    expect(registrants).toEqual([
      expect.objectContaining({
        answers: [
          { slug: "dietary", label: "Dietary restrictions", value: "Vegan" },
        ],
      }),
    ]);
  });
});

describe("cancelPendingPaymentRegistration", () => {
  it("promotes the next waitlisted registrant once a hold it releases was blocking capacity", async () => {
    const userA = await insertUser("u1");
    const userB = await insertUser("u2");
    const { categoryId, tierId } = await insertCategoryAndTier();
    const eventId = await insertEvent({ categoryId });
    await setTierCapacityAndPrice(eventId, tierId, {
      capacity: 1,
      price: 1000,
    });

    const held = (await createAttendeeRsvp(eventId, tierId, userA, null)) as {
      status: "awaiting_payment";
      registrationId: number;
    };
    const waitlistedResult = await createAttendeeRsvp(
      eventId,
      tierId,
      userB,
      null,
    );
    expect(waitlistedResult).toMatchObject({
      status: "waitlisted",
      requiresCard: true,
    });
    // Simulates userB having already completed card setup (#158) — that
    // flow itself is tested in waitlistCardSetup.server.test.ts.
    await db
      .update(user)
      .set({ stripeCustomerId: "cus_test" })
      .where(eq(user.id, userB));
    await db
      .update(registrations)
      .set({ stripePaymentMethodId: "pm_test" })
      .where(
        and(eq(registrations.tierId, tierId), eq(registrations.userId, userB)),
      );

    await cancelPendingPaymentRegistration(
      held.registrationId,
      memberAbility(userA),
    );

    const waitlistedReg = await db.query.registrations.findFirst({
      where: and(
        eq(registrations.tierId, tierId),
        eq(registrations.userId, userB),
      ),
    });
    expect(waitlistedReg?.status).toBe("confirmed");
  });

  it("does not promote when the registration is no longer awaiting_payment", async () => {
    const userA = await insertUser("u1");
    const userB = await insertUser("u2");
    const { categoryId, tierId } = await insertCategoryAndTier();
    const eventId = await insertEvent({ categoryId });
    await setTierCapacityAndPrice(eventId, tierId, {
      capacity: 1,
      price: 1000,
    });

    const held = (await createAttendeeRsvp(eventId, tierId, userA, null)) as {
      status: "awaiting_payment";
      registrationId: number;
    };
    await createAttendeeRsvp(eventId, tierId, userB, null);
    // The webhook already resolved this hold (e.g. payment succeeded).
    await db
      .update(registrations)
      .set({ status: "confirmed" })
      .where(eq(registrations.id, held.registrationId));

    await cancelPendingPaymentRegistration(
      held.registrationId,
      memberAbility(userA),
    );

    const waitlistedReg = await db.query.registrations.findFirst({
      where: and(
        eq(registrations.tierId, tierId),
        eq(registrations.userId, userB),
      ),
    });
    expect(waitlistedReg?.status).toBe("waitlisted");
  });
});

describe("cancelRsvp", () => {
  it("refunds a succeeded payment when cancelling a confirmed paid registration", async () => {
    const userId = await insertUser();
    const { categoryId, tierId } = await insertCategoryAndTier();
    const eventId = await insertEvent({ categoryId });
    await setTierCapacityAndPrice(eventId, tierId, { price: 1000 });
    const [reg] = await db
      .insert(registrations)
      .values({ eventId, tierId, userId, status: "confirmed" })
      .returning({ id: registrations.id });
    await db.insert(payments).values({
      registrationId: reg.id,
      stripePaymentIntentId: "pi_test_existing",
      amount: 1000,
      status: "succeeded",
    });

    const result = await cancelRsvp(reg.id, memberAbility(userId));

    expect(result).toMatchObject({ ok: true, previousStatus: "confirmed" });
    expect(createRefund).toHaveBeenCalledWith({
      payment_intent: "pi_test_existing",
      amount: 1000,
    });
    const payment = await db.query.payments.findFirst({
      where: eq(payments.registrationId, reg.id),
    });
    expect(payment?.stripeRefundId).toBe("re_test_1");
  });

  it("does not attempt a refund when cancelling a free confirmed registration", async () => {
    const userId = await insertUser();
    const { categoryId, tierId } = await insertCategoryAndTier();
    const eventId = await insertEvent({ categoryId });
    const [reg] = await db
      .insert(registrations)
      .values({ eventId, tierId, userId, status: "confirmed" })
      .returning({ id: registrations.id });

    await cancelRsvp(reg.id, memberAbility(userId));

    expect(createRefund).not.toHaveBeenCalled();
  });

  it("does not attempt a refund when cancelling a waitlisted registration", async () => {
    const userId = await insertUser();
    const { categoryId, tierId } = await insertCategoryAndTier();
    const eventId = await insertEvent({ categoryId });
    await setTierCapacityAndPrice(eventId, tierId, { price: 1000 });
    const [reg] = await db
      .insert(registrations)
      .values({ eventId, tierId, userId, status: "waitlisted" })
      .returning({ id: registrations.id });

    const result = await cancelRsvp(reg.id, memberAbility(userId));

    expect(result).toMatchObject({ ok: true, previousStatus: "waitlisted" });
    expect(createRefund).not.toHaveBeenCalled();
  });
});

describe("cancelAllRegistrationsForEvent", () => {
  it("cancels every active registration, refunding captured payments and cancelling outstanding holds", async () => {
    const confirmedUser = await insertUser("u1");
    const waitlistedUser = await insertUser("u2");
    const holdUser = await insertUser("u3");
    const { categoryId, tierId } = await insertCategoryAndTier();
    const eventId = await insertEvent({ categoryId });
    await setTierCapacityAndPrice(eventId, tierId, { price: 1000 });

    const [confirmedReg] = await db
      .insert(registrations)
      .values({
        eventId,
        tierId,
        userId: confirmedUser,
        status: "confirmed",
      })
      .returning({ id: registrations.id });
    await db.insert(payments).values({
      registrationId: confirmedReg.id,
      stripePaymentIntentId: "pi_confirmed",
      amount: 1000,
      status: "succeeded",
    });

    await db.insert(registrations).values({
      eventId,
      tierId,
      userId: waitlistedUser,
      status: "waitlisted",
    });

    const [holdReg] = await db
      .insert(registrations)
      .values({
        eventId,
        tierId,
        userId: holdUser,
        status: "awaiting_payment",
        expiresAt: new Date(Date.now() + 60_000),
      })
      .returning({ id: registrations.id });
    await db.insert(payments).values({
      registrationId: holdReg.id,
      stripePaymentIntentId: "pi_hold",
      amount: 1000,
      status: "pending",
    });

    const result = await cancelAllRegistrationsForEvent(eventId);
    expect(result).toEqual({ ok: true });

    const regs = await db.query.registrations.findMany({
      where: eq(registrations.eventId, eventId),
    });
    expect(regs.every((r) => r.status === "cancelled")).toBe(true);

    expect(createRefund).toHaveBeenCalledWith({
      payment_intent: "pi_confirmed",
      amount: 1000,
    });
    expect(cancelPaymentIntent).toHaveBeenCalledWith("pi_hold");
  });

  it("is a no-op with no active registrations", async () => {
    const { categoryId } = await insertCategoryAndTier();
    const eventId = await insertEvent({ categoryId });

    const result = await cancelAllRegistrationsForEvent(eventId);

    expect(result).toEqual({ ok: true });
    expect(createRefund).not.toHaveBeenCalled();
    expect(cancelPaymentIntent).not.toHaveBeenCalled();
  });
});

describe("who may cancel a registration", () => {
  async function confirmedRegistration() {
    const ownerId = await insertUser();
    const { categoryId, tierId } = await insertCategoryAndTier();
    const eventId = await insertEvent({ categoryId });
    const [reg] = await db
      .insert(registrations)
      .values({ eventId, tierId, userId: ownerId, status: "confirmed" })
      .returning({ id: registrations.id });
    return { ownerId, eventId, registrationId: reg.id };
  }

  async function statusOf(registrationId: number) {
    const reg = await db.query.registrations.findFirst({
      where: eq(registrations.id, registrationId),
    });
    return reg?.status;
  }

  it("lets the member cancel their own", async () => {
    const { ownerId, registrationId } = await confirmedRegistration();

    const result = await cancelRsvp(registrationId, memberAbility(ownerId));

    expect(result).toMatchObject({ ok: true });
    expect(await statusOf(registrationId)).toBe("cancelled");
  });

  it("refuses another member, and leaves the registration alone", async () => {
    const { registrationId } = await confirmedRegistration();

    const result = await cancelRsvp(registrationId, memberAbility("someone"));

    expect(result).toEqual({ error: "Not authorized" });
    expect(await statusOf(registrationId)).toBe("confirmed");
  });

  it("lets a site admin cancel it for the member", async () => {
    const { registrationId } = await confirmedRegistration();
    const admin = defineAbilitiesFor({ id: "admin", roles: ["superadmin"] });

    const result = await cancelRsvp(registrationId, admin);

    expect(result).toMatchObject({ ok: true });
    expect(await statusOf(registrationId)).toBe("cancelled");
  });

  it("refuses another member's pending-payment cancel too", async () => {
    const { registrationId } = await confirmedRegistration();

    const result = await cancelPendingPaymentRegistration(
      registrationId,
      memberAbility("someone"),
    );

    expect(result).toEqual({ error: "Not authorized" });
  });
});
