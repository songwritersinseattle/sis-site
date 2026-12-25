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
import { eq } from "drizzle-orm";
import {
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  stubDbTransactions,
  db,
} from "~/test/db";

// ── module mocks ──────────────────────────────────────────────────────────────

const copyFails = vi.hoisted(() => ({ value: false }));
vi.mock("~/lib/events/tiers.server", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/lib/events/tiers.server")>();
  return {
    ...actual,
    copySeriesTierFieldsToEvent: (
      ...args: Parameters<typeof actual.copySeriesTierFieldsToEvent>
    ) => {
      if (copyFails.value) throw new Error("copy failed");
      return actual.copySeriesTierFieldsToEvent(...args);
    },
  };
});

// ── imports after mocks ───────────────────────────────────────────────────────

import { eventCategories, eventSeries, events } from "~/lib/db/schema";
import {
  cancelEvent,
  createSeriesEvent,
  createStandaloneEvent,
  rescheduleSeriesEvent,
  updateEventInfo,
} from "~/lib/events/eventLifecycle.server";
import { eventLocalSchedule } from "~/lib/events/eventTime";

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
beforeEach(() => {
  copyFails.value = false;
});
afterEach(rollbackDb);

async function insertSeries() {
  const [series] = await db
    .insert(eventSeries)
    .values({ name: "Test Series", startTime: "19:00:00", endTime: "21:00:00" })
    .returning({ id: eventSeries.id });
  return series.id;
}

const INFO = {
  startTime: "19:00:00",
  endTime: "21:00:00",
};

describe("createSeriesEvent", () => {
  it("creates the event", async () => {
    const seriesId = await insertSeries();

    const event = await createSeriesEvent(seriesId, "2026-06-13", INFO);

    const row = await db.query.events.findFirst({
      where: eq(events.id, event.id),
    });
    expect(row?.originalDate).toBe("2026-06-13");
  });

  it("leaves no event behind when copying the tier fields fails", async () => {
    const seriesId = await insertSeries();
    copyFails.value = true;

    await expect(
      createSeriesEvent(seriesId, "2026-06-13", INFO),
    ).rejects.toThrow("copy failed");

    const rows = await db
      .select()
      .from(events)
      .where(eq(events.seriesId, seriesId));
    expect(rows).toHaveLength(0);
  });
});

// ── startsAt / endsAt are written alongside the wall-clock columns (#389) ────

async function findEvent(id: number) {
  const row = await db.query.events.findFirst({ where: eq(events.id, id) });
  return row!;
}

describe("event instants", () => {
  it("createSeriesEvent writes the instants in the series' zone", async () => {
    const [series] = await db
      .insert(eventSeries)
      .values({
        name: "Eastern Series",
        startTime: "19:00",
        endTime: "21:00",
        timeZone: "America/New_York",
      })
      .returning({ id: eventSeries.id });

    const created = await createSeriesEvent(series.id, "2026-07-04", INFO);

    const row = await findEvent(created.id);
    expect(row.timeZone).toBe("America/New_York");
    expect(row.startsAt?.toISOString()).toBe("2026-07-04T23:00:00.000Z");
    expect(row.endsAt?.toISOString()).toBe("2026-07-05T01:00:00.000Z");
  });

  it("createSeriesEvent lets the caller pick a zone", async () => {
    const seriesId = await insertSeries();

    const created = await createSeriesEvent(seriesId, "2026-07-04", {
      ...INFO,
      timeZone: "Asia/Tokyo",
    });

    const row = await findEvent(created.id);
    expect(row.timeZone).toBe("Asia/Tokyo");
    expect(row.startsAt?.toISOString()).toBe("2026-07-04T10:00:00.000Z");
  });

  it("createStandaloneEvent writes Pacific instants by default", async () => {
    const [category] = await db
      .insert(eventCategories)
      .values({ name: "Workshops", slug: "workshops" })
      .returning({ id: eventCategories.id });

    const created = await createStandaloneEvent({
      categoryId: category.id,
      title: "Workshop",
      date: "2026-01-10",
      startTime: "19:00",
      endTime: "21:00",
    });

    const row = await findEvent(created.id);
    expect(row.timeZone).toBe("America/Los_Angeles");
    expect(row.startsAt?.toISOString()).toBe("2026-01-11T03:00:00.000Z");
    expect(row.endsAt?.toISOString()).toBe("2026-01-11T05:00:00.000Z");
  });

  it("rescheduleSeriesEvent writes instants for a newly materialized row", async () => {
    const seriesId = await insertSeries();
    const series = (await db.query.eventSeries.findFirst({
      where: eq(eventSeries.id, seriesId),
    }))!;

    await rescheduleSeriesEvent(series, "2026-07-04", "2026-07-11");

    const row = (await db.query.events.findFirst({
      where: eq(events.seriesId, seriesId),
    }))!;
    expect(eventLocalSchedule(row).date).toBe("2026-07-11");
    expect(row.startsAt?.toISOString()).toBe("2026-07-12T02:00:00.000Z");
  });

  it("rescheduleSeriesEvent moves the instants of an existing row, keeping its own times", async () => {
    const seriesId = await insertSeries();
    const series = (await db.query.eventSeries.findFirst({
      where: eq(eventSeries.id, seriesId),
    }))!;
    const created = await createSeriesEvent(seriesId, "2026-07-04", {
      startTime: "20:00",
      endTime: "22:00",
    });

    await rescheduleSeriesEvent(series, "2026-07-04", "2026-07-11");

    const row = await findEvent(created.id);
    expect(eventLocalSchedule(row).date).toBe("2026-07-11");
    // 20:00 PDT, the event's own start time rather than the series' 19:00.
    expect(row.startsAt?.toISOString()).toBe("2026-07-12T03:00:00.000Z");
  });

  it("updateEventInfo recomputes the instants when times or zone change", async () => {
    const seriesId = await insertSeries();
    const created = await createSeriesEvent(seriesId, "2026-07-04", INFO);

    await updateEventInfo(created.id, { startTime: "18:00", endTime: "20:00" });
    let row = await findEvent(created.id);
    expect(row.startsAt?.toISOString()).toBe("2026-07-05T01:00:00.000Z");

    await updateEventInfo(created.id, { timeZone: "America/New_York" });
    row = await findEvent(created.id);
    expect(row.startsAt?.toISOString()).toBe("2026-07-04T22:00:00.000Z");
    expect(row.endsAt?.toISOString()).toBe("2026-07-05T00:00:00.000Z");
  });

  it("cancelEvent recomputes the instants when it moves the date", async () => {
    const seriesId = await insertSeries();
    const created = await createSeriesEvent(seriesId, "2026-07-04", INFO);

    await cancelEvent(created.id, { date: "2026-07-18" });

    const row = await findEvent(created.id);
    expect(row.status).toBe("cancelled");
    expect(row.startsAt?.toISOString()).toBe("2026-07-19T02:00:00.000Z");
  });
});
