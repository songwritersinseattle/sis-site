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
import { eq } from "drizzle-orm";
import { action, loader } from "~/routes/admin/events/index";
import {
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  stubDbTransactions,
  db,
} from "~/test/db";
import {
  eventCategories,
  eventSeries,
  events,
  registrations,
  registrationTiers,
  user,
} from "~/lib/db/schema";
import { eventTimes } from "~/test/events";
import { eventLocalDateSql } from "~/lib/events/eventSql";

vi.mock("react-router", () => ({
  createContext: () => ({}),
  redirect: (url: string) => ({ redirected: url }),
}));

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makeArgs(request?: Request): any {
  return { request, context: new Map([[readDbContext, db]]) };
}

function makePostRequest(fields: Record<string, string>): Request {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    formData.set(key, value);
  }
  return new Request("http://localhost/admin/events", {
    method: "POST",
    body: formData,
  });
}

async function insertCategory(name: string, slug: string) {
  const [category] = await db
    .insert(eventCategories)
    .values({ name, slug })
    .returning({ id: eventCategories.id });
  return category;
}

const validFields = {
  _action: "createEvent",
  title: "Songwriter Meetup",
  date: "2026-09-15",
  startTime: "19:00",
  endTime: "21:00",
};

describe("admin standalone events action — createEvent", () => {
  it("creates a series-less event in the submitted category", async () => {
    const category = await insertCategory("Workshop", "workshop");

    const result = await action(
      makeArgs(
        makePostRequest({ ...validFields, categoryId: String(category.id) }),
      ),
    );

    const created = await db.query.events.findFirst({
      where: eq(events.title, "Songwriter Meetup"),
    });
    expect(created).toMatchObject({
      seriesId: null,
      categoryId: category.id,
      // Nothing rescheduled it out of a series occurrence, so originalDate
      // matches the date it was created for.
      originalDate: "2026-09-15",
      ...eventTimes({ date: "2026-09-15" }),
      status: "scheduled",
    });
    expect(result).toStrictEqual({
      redirected: `/events/${created!.id}/manage`,
    });
  });

  it("lets two standalone events share a date", async () => {
    const category = await insertCategory("Workshop", "workshop");

    await action(
      makeArgs(
        makePostRequest({ ...validFields, categoryId: String(category.id) }),
      ),
    );
    await action(
      makeArgs(
        makePostRequest({
          ...validFields,
          title: "Second Meetup",
          categoryId: String(category.id),
        }),
      ),
    );

    const sameDay = await db.query.events.findMany({
      where: eq(eventLocalDateSql, "2026-09-15"),
    });
    expect(sameDay).toHaveLength(2);
  });

  it.each([
    ["no category", { categoryId: "" }],
    ["a nonexistent category", { categoryId: "999999" }],
    ["no title", { title: "" }],
    ["an unparseable date", { date: "not-a-date" }],
    ["no start time", { startTime: "" }],
  ])("throws a 400 given %s", async (_label, overrides) => {
    const category = await insertCategory("Workshop", "workshop");

    await expect(
      action(
        makeArgs(
          makePostRequest({
            ...validFields,
            categoryId: String(category.id),
            ...overrides,
          }),
        ),
      ),
    ).rejects.toMatchObject({ status: 400 });
  });
});

describe("admin standalone events action — deleteEvent", () => {
  it("deletes a standalone event", async () => {
    const category = await insertCategory("Workshop", "workshop");
    const [event] = await db
      .insert(events)
      .values({
        categoryId: category.id,
        originalDate: "2026-09-15",
        ...eventTimes({
          date: "2026-09-15",
          startTime: "19:00",
          endTime: "21:00",
        }),
      })
      .returning({ id: events.id });

    await action(
      makeArgs(
        makePostRequest({ _action: "deleteEvent", id: String(event.id) }),
      ),
    );

    expect(
      await db.query.events.findFirst({ where: eq(events.id, event.id) }),
    ).toBeUndefined();
  });

  it("refuses to delete a series-backed event", async () => {
    const category = await insertCategory("Showcase", "showcase");
    const [series] = await db
      .insert(eventSeries)
      .values({
        name: "Monthly Showcase",
        categoryId: category.id,
        startTime: "19:00",
        endTime: "21:00",
      })
      .returning({ id: eventSeries.id });
    const [event] = await db
      .insert(events)
      .values({
        seriesId: series.id,
        originalDate: "2026-09-15",
        ...eventTimes({
          date: "2026-09-15",
          startTime: "19:00",
          endTime: "21:00",
        }),
      })
      .returning({ id: events.id });

    await expect(
      action(
        makeArgs(
          makePostRequest({ _action: "deleteEvent", id: String(event.id) }),
        ),
      ),
    ).rejects.toMatchObject({ status: 400 });

    expect(
      await db.query.events.findFirst({ where: eq(events.id, event.id) }),
    ).toBeDefined();
  });
});

describe("admin events loader", () => {
  const base = { startTime: "19:00", endTime: "21:00" };

  async function insertSeries(name: string, categoryId: number) {
    const [series] = await db
      .insert(eventSeries)
      .values({ name, categoryId, ...base })
      .returning({ id: eventSeries.id });
    return series.id;
  }

  async function insertStandalone(
    categoryId: number,
    title: string,
    date: string,
    overrides: Partial<typeof events.$inferInsert> = {},
  ) {
    const [event] = await db
      .insert(events)
      .values({
        categoryId,
        originalDate: date,
        ...eventTimes({ date }),
        title,
        ...base,
        ...overrides,
      })
      .returning({ id: events.id });
    return event.id;
  }

  async function insertSeriesEvent(
    seriesId: number,
    date: string,
    overrides: Partial<typeof events.$inferInsert> = {},
  ) {
    const [event] = await db
      .insert(events)
      .values({
        seriesId,
        originalDate: date,
        ...eventTimes({ date }),
        ...base,
        ...overrides,
      })
      .returning({ id: events.id });
    return event.id;
  }

  const titles = (result: Awaited<ReturnType<typeof loader>>) =>
    result.events.map((event) => event.title);

  function argsFor(query = "") {
    return makeArgs(new Request(`http://localhost/admin/events${query}`));
  }

  it("lists every event — standalone and series-backed, hidden and public, past and upcoming — newest first", async () => {
    const showcase = await insertCategory("Showcase", "showcase");
    const workshop = await insertCategory("Workshop", "workshop");
    const seriesId = await insertSeries("Monthly Showcase", showcase.id);
    await insertSeriesEvent(seriesId, "2026-09-01", { isPublic: true });
    await insertStandalone(workshop.id, "Songwriter Meetup", "2026-09-15");
    await insertStandalone(workshop.id, "Old Workshop", "2020-01-01", {
      status: "cancelled",
    });

    const result = await loader(argsFor());

    expect(result.events).toStrictEqual([
      {
        id: expect.any(Number),
        date: "2026-09-15",
        title: "Songwriter Meetup",
        seriesId: null,
        seriesName: null,
        categoryName: "Workshop",
        isPublic: false,
        status: "scheduled",
        attendeeCount: 0,
      },
      {
        id: expect.any(Number),
        date: "2026-09-01",
        // A series event with no title of its own shows its series' name.
        title: "Monthly Showcase",
        seriesId,
        seriesName: "Monthly Showcase",
        categoryName: "Showcase",
        isPublic: true,
        status: "scheduled",
        attendeeCount: 0,
      },
      expect.objectContaining({ title: "Old Workshop", status: "cancelled" }),
    ]);
    expect(result.totalCount).toBe(3);
  });

  it("counts confirmed attendees only", async () => {
    const workshop = await insertCategory("Workshop", "workshop");
    const eventId = await insertStandalone(
      workshop.id,
      "Workshop",
      "2026-09-15",
    );
    const [tier] = await db
      .insert(registrationTiers)
      .values({ categoryId: workshop.id, name: "Attendee", slug: "attendee" })
      .returning({ id: registrationTiers.id });
    await db.insert(user).values(
      ["a", "b", "c"].map((id) => ({
        id,
        name: id,
        email: `${id}@example.com`,
      })),
    );
    await db.insert(registrations).values([
      { eventId, tierId: tier.id, userId: "a", status: "confirmed" },
      { eventId, tierId: tier.id, userId: "b", status: "confirmed" },
      { eventId, tierId: tier.id, userId: "c", status: "waitlisted" },
    ]);

    const result = await loader(argsFor());

    expect(result.events[0].attendeeCount).toBe(2);
  });

  it("sorts by the requested column and direction, falling back to date for an unknown one", async () => {
    const workshop = await insertCategory("Workshop", "workshop");
    await insertStandalone(workshop.id, "Banana", "2026-01-01");
    await insertStandalone(workshop.id, "Apple", "2026-03-01");
    await insertStandalone(workshop.id, "Cherry", "2026-02-01");

    expect(titles(await loader(argsFor("?sort=title&dir=asc")))).toEqual([
      "Apple",
      "Banana",
      "Cherry",
    ]);
    expect(titles(await loader(argsFor("?sort=date&dir=asc")))).toEqual([
      "Banana",
      "Cherry",
      "Apple",
    ]);
    expect(titles(await loader(argsFor("?sort=nope")))).toEqual([
      "Apple",
      "Cherry",
      "Banana",
    ]);
  });

  it("filters by title, series, category, visibility, status and date range", async () => {
    const showcase = await insertCategory("Showcase", "showcase");
    const workshop = await insertCategory("Workshop", "workshop");
    const seriesId = await insertSeries("Monthly Showcase", showcase.id);
    await insertSeriesEvent(seriesId, "2026-03-01", { isPublic: true });
    await insertStandalone(workshop.id, "Spring Workshop", "2026-04-01");
    await insertStandalone(workshop.id, "Summer Workshop", "2026-07-01", {
      isPublic: true,
    });
    await insertStandalone(workshop.id, "Cancelled Workshop", "2026-08-01", {
      status: "cancelled",
    });

    expect(titles(await loader(argsFor("?f_title=summer")))).toEqual([
      "Summer Workshop",
    ]);
    expect(titles(await loader(argsFor(`?f_series=${seriesId}`)))).toEqual([
      "Monthly Showcase",
    ]);
    expect(await loader(argsFor("?f_series=standalone"))).toMatchObject({
      totalCount: 3,
    });
    expect(titles(await loader(argsFor(`?f_category=${showcase.id}`)))).toEqual(
      ["Monthly Showcase"],
    );
    expect(titles(await loader(argsFor("?f_visibility=public")))).toEqual([
      "Summer Workshop",
      "Monthly Showcase",
    ]);
    expect(titles(await loader(argsFor("?f_status=cancelled")))).toEqual([
      "Cancelled Workshop",
    ]);
    expect(
      titles(await loader(argsFor("?f_date=2026-03-15..2026-07-15"))),
    ).toEqual(["Summer Workshop", "Spring Workshop"]);
  });

  it("reads each event's date in its own time zone, for the date filter and the list", async () => {
    const workshop = await insertCategory("Workshop", "workshop");
    // 7am in Tokyo on July 1 is still June 30 in UTC and in Seattle.
    await insertStandalone(workshop.id, "Tokyo Morning", "2026-07-01", {
      timeZone: "Asia/Tokyo",
      ...eventTimes({
        date: "2026-07-01",
        startTime: "07:00",
        endTime: "09:00",
        timeZone: "Asia/Tokyo",
      }),
    });

    const result = await loader(argsFor("?f_date=2026-07-01..2026-07-01"));
    expect(titles(result)).toEqual(["Tokyo Morning"]);
    expect(result.events[0].date).toBe("2026-07-01");
    expect(
      titles(await loader(argsFor("?f_date=2026-06-30..2026-06-30"))),
    ).toEqual([]);
  });

  it("echoes the filters it applied, and ignores values it doesn't recognize", async () => {
    const result = await loader(
      argsFor("?f_status=bogus&f_visibility=maybe&f_series=abc&f_title=x"),
    );

    expect(result.columnFilters).toEqual([{ id: "title", value: "x" }]);
  });

  it("paginates, and clamps a page past the end", async () => {
    const workshop = await insertCategory("Workshop", "workshop");
    for (let day = 1; day <= 30; day++) {
      await insertStandalone(
        workshop.id,
        `Event ${String(day).padStart(2, "0")}`,
        `2026-06-${String(day).padStart(2, "0")}`,
      );
    }

    const first = await loader(argsFor());
    expect(first.events).toHaveLength(25);
    expect(first.totalCount).toBe(30);

    const second = await loader(argsFor("?page=1"));
    expect(titles(second)).toEqual([
      "Event 05",
      "Event 04",
      "Event 03",
      "Event 02",
      "Event 01",
    ]);

    const clamped = await loader(argsFor("?page=99"));
    expect(clamped.pageIndex).toBe(1);
  });

  it("offers the categories and series for the filter dropdowns", async () => {
    const showcase = await insertCategory("Showcase", "showcase");
    await insertCategory("Workshop", "workshop");
    await insertSeries("Monthly Showcase", showcase.id);

    const result = await loader(argsFor());

    expect(result.categories.map((c) => c.name)).toEqual([
      "Showcase",
      "Workshop",
    ]);
    expect(result.seriesList.map((s) => s.name)).toEqual(["Monthly Showcase"]);
  });
});
