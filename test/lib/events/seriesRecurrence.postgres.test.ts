import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { eventSeries } from "~/lib/db/schema";
import {
  buildRRule,
  parseRRule,
  recurrenceColumns,
  seriesRecurrence,
  seriesRRule,
} from "~/lib/events/schedule";
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

const insertSeries = async (values: Partial<typeof eventSeries.$inferInsert>) =>
  (
    await db
      .insert(eventSeries)
      .values({ name: "Series", ...values })
      .returning()
  )[0];

describe("seriesRecurrence / recurrenceColumns", () => {
  const rules = [
    "FREQ=WEEKLY;BYDAY=TU",
    "FREQ=MONTHLY;BYDAY=2SA",
    "FREQ=MONTHLY;BYDAY=-1FR;UNTIL=20261231T000000Z",
    "DTSTART:20260615T000000Z\nRRULE:FREQ=MONTHLY;BYDAY=2SA;INTERVAL=3",
    "DTSTART:20260105T000000Z\nRRULE:FREQ=WEEKLY;BYDAY=MO;INTERVAL=2;UNTIL=20270601T000000Z",
  ];

  it.each(rules)("round-trips %j through the columns", async (rrule) => {
    const parsed = parseRRule(rrule)!;
    const row = await insertSeries(recurrenceColumns(parsed));
    expect(seriesRecurrence(row)).toEqual(parsed);
    expect(seriesRRule(row)).toBe(buildRRule(parsed));
  });

  it("is null for a series that doesn't recur", async () => {
    const row = await insertSeries(recurrenceColumns(null));
    expect(seriesRecurrence(row)).toBeNull();
    expect(seriesRRule(row)).toBeNull();
  });
});

describe("event_series_recurrence_shape", () => {
  it.each([
    [
      "a weekly rule with an ordinal",
      {
        recurrenceFreq: "weekly",
        recurrenceWeekday: "SA",
        recurrenceOrdinal: 2,
      },
    ],
    [
      "a monthly rule without an ordinal",
      { recurrenceFreq: "monthly", recurrenceWeekday: "SA" },
    ],
    [
      "a monthly rule with ordinal 5",
      {
        recurrenceFreq: "monthly",
        recurrenceWeekday: "SA",
        recurrenceOrdinal: 5,
      },
    ],
    ["a rule with no weekday", { recurrenceFreq: "weekly" }],
    ["a weekday with no frequency", { recurrenceWeekday: "SA" }],
    [
      "an interval above 1 with no anchor date",
      {
        recurrenceFreq: "weekly",
        recurrenceWeekday: "SA",
        recurrenceInterval: 2,
      },
    ],
  ] as const)("rejects %s", async (_label, columns) => {
    await expect(insertSeries(columns)).rejects.toMatchObject({
      cause: { constraint: "event_series_recurrence_shape" },
    });
  });
});

// The migration backfills the recurrence columns from the stored RRULE with
// SQL, not parseRRule, so check the two agree on every shape the form builds.
