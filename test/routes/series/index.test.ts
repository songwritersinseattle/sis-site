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
import { loader } from "~/routes/series/index";
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";
import { getUpcomingDates } from "~/lib/events/schedule";

// ── module mocks ──────────────────────────────────────────────────────────────

vi.mock("react-router", () => ({
  createContext: () => ({}),
  Link: () => null,
}));

// ── imports after mocks ───────────────────────────────────────────────────────

import { eventSeries, eventCategories, events } from "~/lib/db/schema";
import { eventTimes } from "~/test/events";

// ── test database lifecycle ───────────────────────────────────────────────────

beforeAll(setupDb);
afterAll(teardownDb);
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

async function loadIndex() {
  return assertLoaderData(
    await loader({
      request: new Request("http://localhost/series"),
      params: {},
      context: new Map([[readDbContext, db]]),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any),
  );
}

async function insertSeries(
  slug: string,
  opts: {
    name?: string;
    rrule?: string | null;
    isPublic?: boolean;
    isActive?: boolean;
    categoryId?: number | null;
  } = {},
) {
  const [series] = await db
    .insert(eventSeries)
    .values({
      name: opts.name ?? "Test Series",
      slug,
      ...recurrenceColumnsFor(
        "rrule" in opts ? opts.rrule! : "FREQ=MONTHLY;BYDAY=2SA",
      ),
      categoryId: opts.categoryId ?? null,
      isPublic: opts.isPublic ?? true,
      isActive: opts.isActive ?? true,
      startTime: "19:00:00",
      endTime: "21:00:00",
    })
    .returning({ id: eventSeries.id });
  return series.id;
}

const [FUTURE_RRULE_DATE] = getUpcomingDates("FREQ=MONTHLY;BYDAY=2SA", 1);

async function insertEvent(
  seriesId: number,
  date: string,
  opts: {
    status?: "scheduled" | "cancelled" | "rescheduled";
    isPublic?: boolean;
    originalDate?: string;
  } = {},
) {
  await db.insert(events).values({
    seriesId,
    originalDate: opts.originalDate ?? date,
    ...eventTimes({ date, startTime: "19:00:00", endTime: "21:00:00" }),
    status: opts.status ?? "scheduled",
    isPublic: opts.isPublic ?? true,
  });
}

// ── loader ────────────────────────────────────────────────────────────────────

describe("series/index loader", () => {
  it("lists a public, active series", async () => {
    await insertSeries("couth-buzzard", { name: "Couth Buzzard" });

    const result = await loadIndex();

    expect(result.seriesList).toHaveLength(1);
    expect(result.seriesList[0].name).toBe("Couth Buzzard");
    expect(result.seriesList[0].slug).toBe("couth-buzzard");
  });

  it("excludes a series with isActive: false", async () => {
    await insertSeries("retired-venue", { isActive: false });

    const result = await loadIndex();

    expect(result.seriesList).toHaveLength(0);
  });

  it("excludes a series with isPublic: false", async () => {
    await insertSeries("hidden-venue", { isPublic: false });

    const result = await loadIndex();

    expect(result.seriesList).toHaveLength(0);
  });

  it("excludes a series with no slug, since it has no public page to link to", async () => {
    await db.insert(eventSeries).values({
      name: "No Slug Series",
      slug: null,
      ...recurrenceColumnsFor("FREQ=MONTHLY;BYDAY=2SA"),
      isPublic: true,
      isActive: true,
      startTime: "19:00:00",
      endTime: "21:00:00",
    });

    const result = await loadIndex();

    expect(result.seriesList).toHaveLength(0);
  });

  it("includes the series' category name when it has a category", async () => {
    const [category] = await db
      .insert(eventCategories)
      .values({ name: "Open Mic", slug: "open-mic" })
      .returning({ id: eventCategories.id });
    await insertSeries("open-mic-night", {
      name: "Open Mic Night",
      categoryId: category.id,
    });

    const result = await loadIndex();

    expect(result.seriesList[0].categoryName).toBe("Open Mic");
  });

  it("reports the date of the next event that exists in the database", async () => {
    const seriesId = await insertSeries("couth-buzzard");
    await insertEvent(seriesId, FUTURE_RRULE_DATE);

    const result = await loadIndex();

    expect(result.seriesList[0].nextDate).toBe(FUTURE_RRULE_DATE);
  });

  it("has no next date when the rrule projects one but no event was created", async () => {
    await insertSeries("couth-buzzard");

    const result = await loadIndex();

    expect(result.seriesList).toHaveLength(1);
    expect(result.seriesList[0].nextDate).toBeNull();
  });

  it("picks the earliest upcoming event, using a rescheduled event's new date", async () => {
    const seriesId = await insertSeries("couth-buzzard");
    await insertEvent(seriesId, "2999-03-01");
    await insertEvent(seriesId, "2999-02-01", {
      status: "rescheduled",
      originalDate: "2999-01-15",
    });

    const result = await loadIndex();

    expect(result.seriesList[0].nextDate).toBe("2999-02-01");
  });

  it("ignores cancelled, hidden and past events", async () => {
    const seriesId = await insertSeries("couth-buzzard");
    await insertEvent(seriesId, "2999-01-01", { status: "cancelled" });
    await insertEvent(seriesId, "2999-01-02", { isPublic: false });
    await insertEvent(seriesId, "2000-01-01");

    const result = await loadIndex();

    expect(result.seriesList[0].nextDate).toBeNull();
  });

  it("still lists a series with no rrule, but with a null next date", async () => {
    await insertSeries("no-schedule", { rrule: null });

    const result = await loadIndex();

    expect(result.seriesList).toHaveLength(1);
    expect(result.seriesList[0].nextDate).toBeNull();
  });

  it("sorts series alphabetically by name", async () => {
    await insertSeries("zebra-lounge", { name: "Zebra Lounge" });
    await insertSeries("apple-cafe", { name: "Apple Cafe" });

    const result = await loadIndex();

    expect(result.seriesList.map((s) => s.name)).toEqual([
      "Apple Cafe",
      "Zebra Lounge",
    ]);
  });
});
