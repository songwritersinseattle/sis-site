import { recurrenceColumnsFor } from "~/test/recurrence";
import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { eq } from "drizzle-orm";
import {
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  db,
  insertTestUser,
} from "~/test/db";
import {
  eventCategories,
  eventSeries,
  eventTierSettings,
  events,
  registrationRequests,
  registrationTiers,
  registrations,
} from "~/lib/db/schema";
import { getUpcomingDates } from "~/lib/events/schedule";
import {
  getReassignmentTargets,
  reassignRegistrationRequest,
} from "~/lib/events/requestReassignment.server";
import { eventTimes } from "~/test/events";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

const RRULE = "FREQ=MONTHLY;BYDAY=2SA";
// Two genuinely future occurrences of RRULE, relative to the real clock.
const [FIRST_DATE, SECOND_DATE] = getUpcomingDates(RRULE, 2);

async function insertFixtures({
  materializeSecond = false,
}: { materializeSecond?: boolean } = {}) {
  const [category] = await db
    .insert(eventCategories)
    .values({ name: "Showcase", slug: "showcase" })
    .returning({ id: eventCategories.id });
  const [tier] = await db
    .insert(registrationTiers)
    .values({
      categoryId: category.id,
      name: "Performer",
      slug: "performer",
      requiresApproval: true,
    })
    .returning({ id: registrationTiers.id });
  const [series] = await db
    .insert(eventSeries)
    .values({
      name: "Test Series",
      ...recurrenceColumnsFor(RRULE),
      categoryId: category.id,
      startTime: "19:00:00",
      endTime: "21:00:00",
    })
    .returning({ id: eventSeries.id });
  const [event] = await db
    .insert(events)
    .values({
      seriesId: series.id,
      originalDate: FIRST_DATE,
      ...eventTimes({
        date: FIRST_DATE,
        startTime: "19:00:00",
        endTime: "21:00:00",
      }),
    })
    .returning({ id: events.id });

  let secondEventId: number | null = null;
  if (materializeSecond) {
    const [secondEvent] = await db
      .insert(events)
      .values({
        seriesId: series.id,
        originalDate: SECOND_DATE,
        ...eventTimes({
          date: SECOND_DATE,
          startTime: "19:00:00",
          endTime: "21:00:00",
        }),
      })
      .returning({ id: events.id });
    secondEventId = secondEvent.id;
  }

  const [request] = await db
    .insert(registrationRequests)
    .values({
      eventId: event.id,
      tierId: tier.id,
      status: "pending",
      additionalInfo: {
        answers: { artistName: "Test Artist" },
        preferredDate: FIRST_DATE,
      },
    })
    .returning();

  return {
    seriesId: series.id,
    tierId: tier.id,
    eventId: event.id,
    secondEventId,
    requestId: request.id,
  };
}

async function insertStandaloneRequest() {
  const [category] = await db
    .insert(eventCategories)
    .values({ name: "Standalone", slug: "standalone" })
    .returning({ id: eventCategories.id });
  const [tier] = await db
    .insert(registrationTiers)
    .values({
      categoryId: category.id,
      name: "Performer",
      slug: "performer",
      requiresApproval: true,
    })
    .returning({ id: registrationTiers.id });
  const [event] = await db
    .insert(events)
    .values({
      categoryId: category.id,
      originalDate: FIRST_DATE,
      ...eventTimes({
        date: FIRST_DATE,
        startTime: "19:00:00",
        endTime: "21:00:00",
      }),
    })
    .returning({ id: events.id });
  const [request] = await db
    .insert(registrationRequests)
    .values({
      eventId: event.id,
      tierId: tier.id,
      status: "pending",
      additionalInfo: { answers: {}, preferredDate: FIRST_DATE },
    })
    .returning();
  return { eventId: event.id, requestId: request.id };
}

describe("getReassignmentTargets", () => {
  it("only offers already-materialized occurrences, not virtual rrule dates", async () => {
    const { requestId } = await insertFixtures({ materializeSecond: true });

    const targets = await getReassignmentTargets(requestId);
    expect(targets).not.toBeNull();
    expect(targets!.map((t) => t.originalDate)).toEqual([SECOND_DATE]);
  });

  it("excludes the request's own current event", async () => {
    const { requestId } = await insertFixtures({ materializeSecond: true });

    const targets = await getReassignmentTargets(requestId);
    expect(targets!.map((t) => t.originalDate)).not.toContain(FIRST_DATE);
  });

  it("excludes a cancelled event", async () => {
    const { seriesId, requestId } = await insertFixtures({
      materializeSecond: true,
    });
    await db
      .update(events)
      .set({ status: "cancelled" })
      .where(eq(events.originalDate, SECOND_DATE));

    const targets = await getReassignmentTargets(requestId);
    expect(targets).toEqual([]);
    // sanity check the update landed on the right series
    const cancelled = await db.query.events.findFirst({
      where: eq(events.originalDate, SECOND_DATE),
    });
    expect(cancelled?.seriesId).toBe(seriesId);
  });

  it("returns an empty list when there are no other materialized events", async () => {
    const { requestId } = await insertFixtures();
    expect(await getReassignmentTargets(requestId)).toEqual([]);
  });

  it("flags a target event whose tier is at effective capacity", async () => {
    const { tierId, secondEventId, requestId } = await insertFixtures({
      materializeSecond: true,
    });
    await db
      .insert(eventTierSettings)
      .values({ eventId: secondEventId!, tierId, capacity: 1 });
    await db.insert(registrations).values({
      eventId: secondEventId!,
      tierId,
      userId: await insertTestUser(),
      status: "confirmed",
    });

    const [target] = (await getReassignmentTargets(requestId))!;
    expect(target.isFull).toBe(true);
  });

  it("does not flag a target event under capacity", async () => {
    const { tierId, secondEventId, requestId } = await insertFixtures({
      materializeSecond: true,
    });
    await db
      .insert(eventTierSettings)
      .values({ eventId: secondEventId!, tierId, capacity: 5 });

    const [target] = (await getReassignmentTargets(requestId))!;
    expect(target.isFull).toBe(false);
  });

  it("returns null when the request's event isn't part of a series", async () => {
    const { requestId } = await insertStandaloneRequest();
    expect(await getReassignmentTargets(requestId)).toBeNull();
  });
});

describe("reassignRegistrationRequest", () => {
  it("moves the request to a materialized event in the series", async () => {
    const { seriesId, eventId, secondEventId, requestId } =
      await insertFixtures({ materializeSecond: true });

    const result = await reassignRegistrationRequest(requestId, secondEventId!);
    expect(result).toEqual({ ok: true });

    const [updated] = await db
      .select()
      .from(registrationRequests)
      .where(eq(registrationRequests.id, requestId));
    expect(updated.eventId).toEqual(secondEventId);
    expect(updated.eventId).not.toEqual(eventId);
    expect(updated.additionalInfo).toMatchObject({
      preferredDate: SECOND_DATE,
    });

    const targetEvent = await db.query.events.findFirst({
      where: eq(events.id, updated.eventId),
    });
    expect(targetEvent).toMatchObject({ seriesId, originalDate: SECOND_DATE });
  });

  it("preserves the request's answers while updating preferredDate", async () => {
    const { secondEventId, requestId } = await insertFixtures({
      materializeSecond: true,
    });
    await reassignRegistrationRequest(requestId, secondEventId!);

    const [updated] = await db
      .select()
      .from(registrationRequests)
      .where(eq(registrationRequests.id, requestId));
    expect(updated.additionalInfo).toMatchObject({
      answers: { artistName: "Test Artist" },
    });
  });

  it("rejects reassigning a non-pending request", async () => {
    const { secondEventId, requestId } = await insertFixtures({
      materializeSecond: true,
    });
    await db
      .update(registrationRequests)
      .set({ status: "accepted" })
      .where(eq(registrationRequests.id, requestId));

    const result = await reassignRegistrationRequest(requestId, secondEventId!);
    expect(result).toEqual({
      error: "Only pending applications can be reassigned.",
    });
  });

  it("rejects reassigning to the request's current event", async () => {
    const { eventId, requestId } = await insertFixtures();

    const result = await reassignRegistrationRequest(requestId, eventId);
    expect(result).toEqual({
      error: "That's already this application's date.",
    });
  });

  it("errors when the event isn't part of a series", async () => {
    const { eventId, requestId } = await insertStandaloneRequest();

    // Any other event id works here — the series check fails first.
    const result = await reassignRegistrationRequest(requestId, eventId + 1);
    expect(result).toEqual({
      error: "This application isn't part of a series.",
    });
  });

  it("404s when the target event doesn't belong to the request's series", async () => {
    const { requestId } = await insertFixtures();
    const { eventId: otherSeriesEventId } = await insertStandaloneRequest();

    await expect(
      reassignRegistrationRequest(requestId, otherSeriesEventId),
    ).rejects.toThrow(Response);
  });
});
