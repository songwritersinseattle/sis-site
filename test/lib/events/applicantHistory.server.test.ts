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
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  stubDbTransactions,
  db,
  insertTestUser,
} from "~/test/db";
import {
  eventCategories,
  eventSeries,
  events,
  registrationTiers,
  registrations,
} from "~/lib/db/schema";
import {
  attachPastPerformances,
  getApplicantPastPerformances,
} from "~/lib/events/applicantHistory.server";
import type { RegistrationRequestDisplay } from "~/lib/events/display";
import { eventTimes } from "~/test/events";

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

async function insertCategoryAndSeries() {
  const [category] = await db
    .insert(eventCategories)
    .values({ name: "Showcase", slug: "showcase" })
    .returning({ id: eventCategories.id });
  const [performerTier] = await db
    .insert(registrationTiers)
    .values({
      categoryId: category.id,
      name: "Performer",
      slug: "performer",
      sortOrder: 0,
      requiresApproval: true,
    })
    .returning({ id: registrationTiers.id });
  const [attendeeTier] = await db
    .insert(registrationTiers)
    .values({
      categoryId: category.id,
      name: "Attendee",
      slug: "attendee",
      sortOrder: 1,
      requiresApproval: false,
    })
    .returning({ id: registrationTiers.id });
  const [series] = await db
    .insert(eventSeries)
    .values({
      name: "Test Series",
      categoryId: category.id,
      startTime: "19:00:00",
      endTime: "21:00:00",
    })
    .returning({ id: eventSeries.id });
  return {
    performerTierId: performerTier.id,
    attendeeTierId: attendeeTier.id,
    seriesId: series.id,
  };
}

async function insertEvent(seriesId: number, date: string) {
  const [event] = await db
    .insert(events)
    .values({
      seriesId,
      originalDate: date,
      ...eventTimes({ date, startTime: "19:00:00", endTime: "21:00:00" }),
    })
    .returning({ id: events.id });
  return event.id;
}

async function register(opts: {
  eventId: number;
  tierId: number;
  userId: string;
  status?: "confirmed" | "waitlisted" | "cancelled";
}) {
  const [registration] = await db
    .insert(registrations)
    .values({
      eventId: opts.eventId,
      tierId: opts.tierId,
      userId: opts.userId,
      status: opts.status ?? "confirmed",
    })
    .returning({ id: registrations.id });
  return registration.id;
}

describe("getApplicantPastPerformances", () => {
  it("matches the applicant's confirmed performances across events", async () => {
    const { performerTierId, seriesId } = await insertCategoryAndSeries();
    const pastEventId = await insertEvent(seriesId, "2025-01-10");
    const currentEventId = await insertEvent(seriesId, "2026-01-10");
    const applicant = await insertTestUser();
    const registrationId = await register({
      eventId: pastEventId,
      tierId: performerTierId,
      userId: applicant,
    });

    const result = await getApplicantPastPerformances(
      applicant,
      currentEventId,
    );

    expect(result).toEqual([
      {
        registrationId,
        eventId: pastEventId,
        eventLabel: "Test Series — 2025-01-10",
        tierName: "Performer",
      },
    ]);
  });

  it("lists the five most recent, newest first", async () => {
    const { performerTierId, seriesId } = await insertCategoryAndSeries();
    const currentEventId = await insertEvent(seriesId, "2026-12-01");
    const applicant = await insertTestUser();
    for (let month = 1; month <= 7; month++) {
      const eventId = await insertEvent(
        seriesId,
        `2026-${String(month).padStart(2, "0")}-10`,
      );
      await register({ eventId, tierId: performerTierId, userId: applicant });
    }

    const result = await getApplicantPastPerformances(
      applicant,
      currentEventId,
    );

    expect(result.map((p) => p.eventLabel)).toEqual([
      "Test Series — 2026-07-10",
      "Test Series — 2026-06-10",
      "Test Series — 2026-05-10",
      "Test Series — 2026-04-10",
      "Test Series — 2026-03-10",
    ]);
  });

  it("excludes the current event", async () => {
    const { performerTierId, seriesId } = await insertCategoryAndSeries();
    const eventId = await insertEvent(seriesId, "2026-01-10");
    const applicant = await insertTestUser();
    await register({ eventId, tierId: performerTierId, userId: applicant });

    expect(await getApplicantPastPerformances(applicant, eventId)).toEqual([]);
  });

  it("excludes registrations for tiers that don't require approval", async () => {
    const { attendeeTierId, seriesId } = await insertCategoryAndSeries();
    const pastEventId = await insertEvent(seriesId, "2025-01-10");
    const currentEventId = await insertEvent(seriesId, "2026-01-10");
    const applicant = await insertTestUser();
    await register({
      eventId: pastEventId,
      tierId: attendeeTierId,
      userId: applicant,
    });

    expect(
      await getApplicantPastPerformances(applicant, currentEventId),
    ).toEqual([]);
  });

  it("only counts confirmed registrations", async () => {
    const { performerTierId, seriesId } = await insertCategoryAndSeries();
    const waitlistedEventId = await insertEvent(seriesId, "2025-01-10");
    const cancelledEventId = await insertEvent(seriesId, "2025-02-10");
    const currentEventId = await insertEvent(seriesId, "2026-01-10");
    const applicant = await insertTestUser();
    await register({
      eventId: waitlistedEventId,
      tierId: performerTierId,
      userId: applicant,
      status: "waitlisted",
    });
    await register({
      eventId: cancelledEventId,
      tierId: performerTierId,
      userId: applicant,
      status: "cancelled",
    });

    expect(
      await getApplicantPastPerformances(applicant, currentEventId),
    ).toEqual([]);
  });

  it("doesn't match other people's registrations", async () => {
    const { performerTierId, seriesId } = await insertCategoryAndSeries();
    const pastEventId = await insertEvent(seriesId, "2025-01-10");
    const currentEventId = await insertEvent(seriesId, "2026-01-10");
    const someoneElse = await insertTestUser();
    const applicant = await insertTestUser();
    await register({
      eventId: pastEventId,
      tierId: performerTierId,
      userId: someoneElse,
    });

    expect(
      await getApplicantPastPerformances(applicant, currentEventId),
    ).toEqual([]);
  });

  it("returns nothing for an applicant with no account", async () => {
    const { seriesId } = await insertCategoryAndSeries();
    const currentEventId = await insertEvent(seriesId, "2026-01-10");

    expect(await getApplicantPastPerformances(null, currentEventId)).toEqual(
      [],
    );
  });
});

describe("attachPastPerformances", () => {
  const base: RegistrationRequestDisplay = {
    id: 1,
    eventId: 999,
    tierId: 1,
    userId: null,
    status: "accepted",
    name: "Someone",
    email: "someone@example.com",
    url: null,
    answers: [],
    rawAnswers: {},
    preferredDate: "2026-01-01",
    createdAt: new Date(),
  };

  it("only attaches past performances to pending requests", async () => {
    const [result] = await attachPastPerformances([base]);
    expect(result.pastPerformances).toBeUndefined();

    const [pendingResult] = await attachPastPerformances([
      { ...base, status: "pending" },
    ]);
    expect(pendingResult.pastPerformances).toEqual([]);
  });

  it("looks up a pending request's history by its userId", async () => {
    const { performerTierId, seriesId } = await insertCategoryAndSeries();
    const pastEventId = await insertEvent(seriesId, "2025-01-10");
    const currentEventId = await insertEvent(seriesId, "2026-01-10");
    const applicant = await insertTestUser();
    await register({
      eventId: pastEventId,
      tierId: performerTierId,
      userId: applicant,
    });

    const [result] = await attachPastPerformances([
      {
        ...base,
        eventId: currentEventId,
        status: "pending",
        userId: applicant,
      },
    ]);

    expect(result.pastPerformances).toEqual([
      expect.objectContaining({ eventId: pastEventId }),
    ]);
  });
});
