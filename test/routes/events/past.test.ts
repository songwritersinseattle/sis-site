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
import { readDbContext } from "~/lib/db-context";
import { loader } from "~/routes/events/past";
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";
import {
  eventCategories,
  eventSeries,
  events,
  registrations,
  registrationTiers,
} from "~/lib/db/schema";
import { userContext } from "~/lib/auth-context";
import { insertUser } from "../my-events/testFixtures";
import { eventTimes } from "~/test/events";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

function makeArgs(query = "") {
  const context = new Map();
  context.set(readDbContext, db);
  return {
    request: new Request(`http://localhost/events/past${query}`),
    params: {},
    context,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

async function insertCategory(name: string) {
  const [category] = await db
    .insert(eventCategories)
    .values({ name, slug: name.toLowerCase().replace(/\s+/g, "-") })
    .returning({ id: eventCategories.id });
  return category.id;
}

async function insertEvent(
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
      ...eventTimes({ date, startTime: "19:00:00", endTime: "21:00:00" }),
      title,
      isPublic: true,
      ...overrides,
    })
    .returning({ id: events.id });
  return event.id;
}

const titles = (result: Awaited<ReturnType<typeof loader>>) =>
  result.pastRows.map((r) => r.event.title);

describe("events/past loader", () => {
  it("says where a signed-in member stood", async () => {
    const categoryId = await insertCategory("Workshop");
    const eventId = await insertEvent(categoryId, "Went", "2020-01-01");
    await insertUser("u1");
    const [tier] = await db
      .insert(registrationTiers)
      .values({ categoryId, name: "Attendee", slug: "attendee" })
      .returning({ id: registrationTiers.id });
    await db
      .insert(registrations)
      .values({ eventId, tierId: tier.id, userId: "u1" });
    const args = makeArgs();
    args.context.set(userContext, { id: "u1" });

    expect((await loader(args)).standings).toEqual({ [eventId]: "confirmed" });
    expect((await loader(makeArgs())).standings).toEqual({});
  });

  it("lists past public events most recent first, and leaves out upcoming ones", async () => {
    const categoryId = await insertCategory("Workshop");
    await insertEvent(categoryId, "Oldest", "2020-01-01");
    await insertEvent(categoryId, "Newest", "2020-03-01");
    await insertEvent(categoryId, "Middle", "2020-02-01");
    await insertEvent(categoryId, "Upcoming", "2099-01-01");

    const result = await loader(makeArgs());

    expect(titles(result)).toEqual(["Newest", "Middle", "Oldest"]);
  });

  it("applies the same visibility rules as the upcoming list", async () => {
    const categoryId = await insertCategory("Workshop");
    await insertEvent(categoryId, "Visible", "2020-01-01");
    await insertEvent(categoryId, "Hidden", "2020-01-02", { isPublic: false });
    await insertEvent(categoryId, "Cancelled", "2020-01-03", {
      status: "cancelled",
    });
    const [privateSeries] = await db
      .insert(eventSeries)
      .values({
        name: "Private Series",
        categoryId,
        isPublic: false,
        startTime: "19:00:00",
        endTime: "21:00:00",
      })
      .returning({ id: eventSeries.id });
    await db.insert(events).values({
      seriesId: privateSeries.id,
      originalDate: "2020-01-04",
      ...eventTimes({
        date: "2020-01-04",
        startTime: "19:00:00",
        endTime: "21:00:00",
      }),
      title: "In a private series",
      isPublic: true,
    });

    const result = await loader(makeArgs());

    expect(titles(result)).toEqual(["Visible"]);
  });

  it("treats an event happening today as upcoming, not past", async () => {
    // Noon in Los Angeles: the event below runs 19:00 to 21:00 that day, so
    // it only counts as upcoming if the clock is before then. Without a fixed
    // clock this failed whenever the suite ran after 9pm Pacific (#662).
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-06-15T19:00:00Z"));
    try {
      const categoryId = await insertCategory("Workshop");
      await insertEvent(categoryId, "Tonight", "2026-06-15");

      const result = await loader(makeArgs());

      expect(titles(result)).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("lists an event once it has ended, even later the same day", async () => {
    // 9:30pm in Los Angeles, half an hour after the event ended.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-06-16T04:30:00Z"));
    try {
      const categoryId = await insertCategory("Workshop");
      await insertEvent(categoryId, "Tonight", "2026-06-15");

      const result = await loader(makeArgs());

      expect(titles(result)).toEqual(["Tonight"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("paginates, and clamps an out-of-range page", async () => {
    const categoryId = await insertCategory("Workshop");
    for (let day = 1; day <= 14; day++) {
      await insertEvent(
        categoryId,
        `Event ${String(day).padStart(2, "0")}`,
        `2020-01-${String(day).padStart(2, "0")}`,
      );
    }

    const first = await loader(makeArgs());
    expect(first.pageCount).toBe(2);
    expect(first.page).toBe(1);
    expect(first.pastRows).toHaveLength(12);
    expect(titles(first)[0]).toBe("Event 14");

    const second = await loader(makeArgs("?page=2"));
    expect(titles(second)).toEqual(["Event 02", "Event 01"]);

    const clamped = await loader(makeArgs("?page=99"));
    expect(clamped.page).toBe(2);
    const junk = await loader(makeArgs("?page=abc"));
    expect(junk.page).toBe(1);
  });

  it("filters by category, and ignores an unknown one", async () => {
    const workshops = await insertCategory("Workshop");
    const showcases = await insertCategory("Showcase");
    await insertEvent(workshops, "A workshop", "2020-01-01");
    await insertEvent(showcases, "A showcase", "2020-01-02");

    const filtered = await loader(makeArgs("?category=showcase"));
    expect(titles(filtered)).toEqual(["A showcase"]);

    const unknown = await loader(makeArgs("?category=nope"));
    expect(titles(unknown)).toHaveLength(2);
  });
});

describe("events/past loader — what counts as past", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  // 7-9pm Pacific on 2026-06-13 ends at 04:00 UTC on the 14th.
  it("moves an event to past the moment it ends, not at midnight", async () => {
    const categoryId = await insertCategory("Workshop");
    await insertEvent(categoryId, "Tonight", "2026-06-13");
    vi.useFakeTimers({ toFake: ["Date"] });

    vi.setSystemTime(new Date("2026-06-14T03:59:00Z")); // 8:59pm, still on
    expect(titles(await loader(makeArgs()))).toEqual([]);

    vi.setSystemTime(new Date("2026-06-14T04:01:00Z")); // 9:01pm, over
    expect(titles(await loader(makeArgs()))).toEqual(["Tonight"]);
  });

  it("goes by the event's own time zone, not Pacific", async () => {
    const categoryId = await insertCategory("Workshop");
    // 7-9pm Tokyo on 2026-06-13 ends at 12:00 UTC.
    await insertEvent(categoryId, "Tokyo night", "2026-06-13", {
      timeZone: "Asia/Tokyo",
      ...eventTimes({ date: "2026-06-13", timeZone: "Asia/Tokyo" }),
    });
    vi.useFakeTimers({ toFake: ["Date"] });

    vi.setSystemTime(new Date("2026-06-13T11:59:00Z"));
    expect(titles(await loader(makeArgs()))).toEqual([]);

    vi.setSystemTime(new Date("2026-06-13T12:01:00Z"));
    expect(titles(await loader(makeArgs()))).toEqual(["Tokyo night"]);
  });
});

describe("events/past loader — online join details (#387)", () => {
  it("never sends an event's join link to the browser", async () => {
    const categoryId = await insertCategory("Support Group");
    await insertEvent(categoryId, "Support Group", "2020-01-01", {
      onlineUrl: "https://zoom.us/j/123",
      onlineInstructions: "Passcode: 4567",
    });

    const result = await loader(makeArgs());

    expect(result.pastRows).toHaveLength(1);
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain("zoom.us");
    expect(serialized).not.toContain("4567");
  });
});
