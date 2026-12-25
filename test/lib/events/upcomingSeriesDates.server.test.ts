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
import { resolveUpcomingSeriesDates } from "~/lib/events/upcomingSeriesDates.server";
import { getUpcomingDates } from "~/lib/events/schedule";
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";
import { eventCategories, eventSeries, events } from "~/lib/db/schema";
import { eventTimes } from "~/test/events";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

// A genuinely future occurrence of FREQ=MONTHLY;BYDAY=2SA, relative to the
// real clock — resolveUpcomingSeriesDates only ever considers occurrences
// getUpcomingDates still reports as upcoming.
const [VALID_RRULE_DATE] = getUpcomingDates("FREQ=MONTHLY;BYDAY=2SA", 1);

async function insertSeries() {
  const [category] = await db
    .insert(eventCategories)
    .values({ name: "Showcase", slug: "showcase" })
    .returning({ id: eventCategories.id });
  const [series] = await db
    .insert(eventSeries)
    .values({
      name: "Test Venue",
      ...recurrenceColumnsFor("FREQ=MONTHLY;BYDAY=2SA"),
      categoryId: category.id,
      startTime: "19:00:00",
      endTime: "21:00:00",
    })
    .returning({ id: eventSeries.id });
  return series.id;
}

async function insertEvent(seriesId: number, isPublic: boolean) {
  await db.insert(events).values({
    seriesId,
    originalDate: VALID_RRULE_DATE,
    ...eventTimes({
      date: VALID_RRULE_DATE,
      startTime: "19:00:00",
      endTime: "21:00:00",
    }),
    status: "scheduled",
    isPublic,
  });
}

describe("resolveUpcomingSeriesDates — hidden events (#226)", () => {
  it("drops a hidden event's occurrence by default", async () => {
    const seriesId = await insertSeries();
    await insertEvent(seriesId, false);

    const result = await resolveUpcomingSeriesDates(
      eq(eventSeries.id, seriesId),
    );

    expect(
      result[0].upcomingDates.some((d) => d.originalDate === VALID_RRULE_DATE),
    ).toBe(false);
  });

  it("keeps a hidden event's occurrence when includeHidden is set", async () => {
    const seriesId = await insertSeries();
    await insertEvent(seriesId, false);

    const result = await resolveUpcomingSeriesDates(
      eq(eventSeries.id, seriesId),
      12,
      { includeHidden: true },
    );

    expect(
      result[0].upcomingDates.some((d) => d.originalDate === VALID_RRULE_DATE),
    ).toBe(true);
  });

  it("keeps a public event's occurrence", async () => {
    const seriesId = await insertSeries();
    await insertEvent(seriesId, true);

    const result = await resolveUpcomingSeriesDates(
      eq(eventSeries.id, seriesId),
    );

    expect(
      result[0].upcomingDates.some((d) => d.originalDate === VALID_RRULE_DATE),
    ).toBe(true);
  });

  it("keeps a purely virtual (not-yet-materialized) occurrence", async () => {
    const seriesId = await insertSeries();

    const result = await resolveUpcomingSeriesDates(
      eq(eventSeries.id, seriesId),
    );

    expect(
      result[0].upcomingDates.some((d) => d.originalDate === VALID_RRULE_DATE),
    ).toBe(true);
  });
});
