import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { asc, desc, eq } from "drizzle-orm";
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";
import {
  eventCategories,
  events,
  eventSeries,
  registrations,
  registrationTiers,
  user,
} from "~/lib/db/schema";
import {
  claimEventAnnouncement,
  countEvents,
  deleteEvent,
  findEventById,
  findSeriesEvent,
  insertEvent,
  listCategoriesOfEvents,
  listEventsOfSeries,
  listEventsWithSeriesAndCategory,
  listEventTableRows,
  listLatestEventsWithSeries,
  listNextEventStarts,
  listSeriesEventsOnDates,
  updateEvent,
} from "~/lib/repositories/events.server";
import { eventTimes } from "~/test/events";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

const insertOn = (date: string, values: Partial<typeof events.$inferInsert>) =>
  insertEvent(db, {
    originalDate: date,
    ...eventTimes({ date, startTime: "19:00:00", endTime: "21:00:00" }),
    ...values,
  });

/**
 * A "Jams" series (category "Open mic") with a past and a future public
 * event, and a hidden standalone "Gala" (category "Showcase") with one
 * confirmed registration.
 */
async function seed() {
  const [openMic, showcase] = await db
    .insert(eventCategories)
    .values([
      { name: "Open mic", slug: "open-mic" },
      { name: "Showcase", slug: "showcase" },
    ])
    .returning();
  const [series] = await db
    .insert(eventSeries)
    .values({
      name: "Jams",
      categoryId: openMic.id,
      startTime: "19:00:00",
      endTime: "21:00:00",
    })
    .returning();
  const past = await insertOn("2020-01-04", {
    seriesId: series.id,
    isPublic: true,
  });
  const future = await insertOn("2099-01-03", {
    seriesId: series.id,
    isPublic: true,
  });
  const gala = await insertOn("2099-02-07", {
    categoryId: showcase.id,
    title: "Gala",
    isPublic: false,
  });
  const [tier] = await db
    .insert(registrationTiers)
    .values({ categoryId: showcase.id, name: "Attendee", slug: "attendee" })
    .returning();
  await db.insert(user).values({ id: "ann", name: "ann", email: "a@x.com" });
  await db.insert(registrations).values({
    eventId: gala.id,
    tierId: tier.id,
    userId: "ann",
    status: "confirmed",
  });
  return {
    seriesId: series.id,
    past: past.id,
    future: future.id,
    gala: gala.id,
  };
}

const oldestFirst = [asc(events.startsAt)];

describe("finding and listing events", () => {
  it("finds by id and by series date", async () => {
    const s = await seed();

    expect((await findEventById(db, s.gala))?.title).toBe("Gala");
    expect((await findSeriesEvent(db, s.seriesId, "2099-01-03"))?.id).toBe(
      s.future,
    );
    expect(await findSeriesEvent(db, s.seriesId, "2099-02-07")).toBeUndefined();
  });

  it("lists a series' events, all or on given dates", async () => {
    const s = await seed();

    const all = await listEventsOfSeries(db, s.seriesId);
    const some = await listSeriesEventsOnDates(
      db,
      [s.seriesId],
      ["2099-01-03"],
    );

    expect(all.map((e) => e.id)).toEqual([s.past, s.future]);
    expect(some.map((e) => e.id)).toEqual([s.future]);
  });

  it("lists the latest events with their series", async () => {
    const s = await seed();

    const rows = await listLatestEventsWithSeries(db, 2);

    expect(rows.map((e) => e.id)).toEqual([s.gala, s.future]);
    expect(rows[1].series?.name).toBe("Jams");
  });

  it("gives the next public start of each series", async () => {
    const s = await seed();

    const rows = await listNextEventStarts(db, [s.seriesId]);

    const future = await findEventById(db, s.future);
    expect(rows).toEqual([
      { seriesId: s.seriesId, nextStartsAt: future?.startsAt },
    ]);
  });
});

describe("filtered lists", () => {
  it("counts events matching a condition", async () => {
    await seed();

    expect(await countEvents(db, undefined)).toBe(3);
    expect(await countEvents(db, eq(eventCategories.slug, "open-mic"))).toBe(2);
  });

  it("pages events with their series and category", async () => {
    const s = await seed();

    const rows = await listEventsWithSeriesAndCategory(db, {
      where: undefined,
      orderBy: [desc(events.startsAt)],
      limit: 1,
      offset: 1,
    });

    expect(rows).toEqual([
      expect.objectContaining({
        event: expect.objectContaining({ id: s.future }),
        eventSeries: expect.objectContaining({ name: "Jams" }),
        categoryName: "Open mic",
      }),
    ]);
    expect(
      await listEventsWithSeriesAndCategory(db, {
        where: undefined,
        orderBy: oldestFirst,
      }),
    ).toHaveLength(3);
  });

  it("builds table rows with title, category and attendance", async () => {
    const s = await seed();

    const rows = await listEventTableRows(db, {
      where: undefined,
      orderBy: oldestFirst,
      limit: 10,
      offset: 0,
    });

    expect(
      rows.map((r) => [r.id, r.title, r.date, Number(r.attendeeCount)]),
    ).toEqual([
      [s.past, "Jams", "2020-01-04", 0],
      [s.future, "Jams", "2099-01-03", 0],
      [s.gala, "Gala", "2099-02-07", 1],
    ]);
  });

  it("lists the categories of matching events", async () => {
    await seed();

    expect(await listCategoriesOfEvents(db, eq(events.isPublic, true))).toEqual(
      [{ slug: "open-mic", name: "Open mic" }],
    );
  });
});

describe("writing events", () => {
  it("updates and deletes one event", async () => {
    const s = await seed();

    await updateEvent(db, s.future, { title: "Renamed" });
    expect((await findEventById(db, s.future))?.title).toBe("Renamed");
    expect((await findEventById(db, s.gala))?.title).toBe("Gala");

    await deleteEvent(db, s.future);
    expect(await findEventById(db, s.future)).toBeUndefined();
  });

  it("claims an announcement only once", async () => {
    const s = await seed();
    const at = new Date("2026-01-01T00:00:00Z");

    expect(await claimEventAnnouncement(db, s.future, at)).toBe(true);
    expect(await claimEventAnnouncement(db, s.future, new Date())).toBe(false);
    expect((await findEventById(db, s.future))?.newEventAnnouncedAt).toEqual(
      at,
    );
  });
});
