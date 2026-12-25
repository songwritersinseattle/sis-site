import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";
import {
  eventCategories,
  events,
  registrationRequests,
  registrations,
  registrationTiers,
  user,
} from "~/lib/db/schema";
import {
  getCalendarMonth,
  getCategoryIdBySlug,
  getListedCategories,
  mineFromRequest,
} from "~/lib/events/publicEvents.server";
import { eventTimes } from "~/test/events";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

async function insertCategory() {
  const [category] = await db
    .insert(eventCategories)
    .values({ name: "Workshop", slug: "workshop", color: "#112233" })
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

describe("getCalendarMonth", () => {
  it("returns the events on the days the month's calendar shows, past or upcoming", async () => {
    const categoryId = await insertCategory();
    // December 2020's calendar runs from November 29 to January 2.
    await insertEvent(categoryId, "Before the grid", "2020-11-28");
    await insertEvent(categoryId, "Last day of Nov", "2020-11-30");
    await insertEvent(categoryId, "First of Dec", "2020-12-01");
    await insertEvent(categoryId, "Last of Dec", "2020-12-31");
    await insertEvent(categoryId, "First of Jan", "2021-01-01");
    await insertEvent(categoryId, "After the grid", "2021-01-03");

    const december = await getCalendarMonth("2020-12");

    expect(december.events.map((e) => e.title)).toEqual([
      "Last day of Nov",
      "First of Dec",
      "Last of Dec",
      "First of Jan",
    ]);
    expect(december.events[1]).toMatchObject({
      categoryName: "Workshop",
      categoryColor: "#112233",
      startTime: "19:00",
    });
  });

  it("files each event under the day it falls on in its own zone", async () => {
    const categoryId = await insertCategory();
    // 7am Tokyo on Mar 1 is still Feb 28 in UTC and in Seattle; 11pm Seattle
    // on Feb 28 is already Mar 1 in UTC. February 2026's calendar has no
    // neighboring days, and March's starts on the 1st.
    await insertEvent(categoryId, "Tokyo morning", "2026-03-01", {
      timeZone: "Asia/Tokyo",
      ...eventTimes({
        date: "2026-03-01",
        startTime: "07:00",
        endTime: "09:00",
        timeZone: "Asia/Tokyo",
      }),
    });
    await insertEvent(categoryId, "Seattle late", "2026-02-28", {
      ...eventTimes({
        date: "2026-02-28",
        startTime: "23:00",
        endTime: "23:30",
      }),
    });

    expect(
      (await getCalendarMonth("2026-03")).events.map((e) => e.title),
    ).toEqual(["Tokyo morning"]);
    expect(
      (await getCalendarMonth("2026-02")).events.map((e) => e.title),
    ).toEqual(["Seattle late"]);
  });

  it("uses the same visibility rules as the other public listings", async () => {
    const categoryId = await insertCategory();
    await insertEvent(categoryId, "Visible", "2020-12-01");
    await insertEvent(categoryId, "Hidden", "2020-12-02", { isPublic: false });
    await insertEvent(categoryId, "Cancelled", "2020-12-03", {
      status: "cancelled",
    });

    const december = await getCalendarMonth("2020-12");

    expect(december.events.map((e) => e.title)).toEqual(["Visible"]);
  });

  it("never includes an event's online join link", async () => {
    const categoryId = await insertCategory();
    await insertEvent(categoryId, "Support Group", "2020-12-01", {
      onlineUrl: "https://zoom.us/j/123",
      onlineInstructions: "Passcode: 4567",
    });

    const december = await getCalendarMonth("2020-12");

    expect(december.events).toHaveLength(1);
    expect(december.events[0].isOnline).toBe(true);
    const serialized = JSON.stringify(december);
    expect(serialized).not.toContain("zoom.us");
    expect(serialized).not.toContain("4567");
  });

  it("includes December through January across the year boundary correctly", async () => {
    const categoryId = await insertCategory();
    await insertEvent(categoryId, "New Year's Eve", "2020-12-31");
    await insertEvent(categoryId, "New Year's Day", "2021-01-01");

    // Both calendars show both days.
    expect((await getCalendarMonth("2020-12")).events).toHaveLength(2);
    expect((await getCalendarMonth("2021-01")).events).toHaveLength(2);
  });

  it("rejects a malformed month", async () => {
    await expect(getCalendarMonth("2020-13")).rejects.toThrow(
      /Not a calendar month/,
    );
    await expect(getCalendarMonth("December")).rejects.toThrow(
      /Not a calendar month/,
    );
  });

  it("narrows to a category", async () => {
    const workshop = await insertCategory();
    const [showcase] = await db
      .insert(eventCategories)
      .values({ name: "Showcase", slug: "showcase" })
      .returning({ id: eventCategories.id });
    await insertEvent(workshop, "A workshop", "2020-12-01");
    await insertEvent(showcase.id, "A showcase", "2020-12-02");

    const december = await getCalendarMonth("2020-12", {
      categoryId: showcase.id,
    });

    expect(december.events.map((e) => e.title)).toEqual(["A showcase"]);
  });
});

describe("getCategoryIdBySlug", () => {
  it("finds a category by slug, and treats an unknown or missing slug as no filter", async () => {
    const categoryId = await insertCategory();

    expect(await getCategoryIdBySlug("workshop")).toBe(categoryId);
    expect(await getCategoryIdBySlug("nope")).toBeNull();
    expect(await getCategoryIdBySlug(null)).toBeNull();
  });
});

describe("mineFromRequest", () => {
  const from = (query: string, userId?: string) =>
    mineFromRequest(new Request(`http://localhost/events${query}`), userId);

  it("applies only with ?show=mine… and someone signed in", () => {
    expect(from("?show=mine", "u1")).toEqual({
      userId: "u1",
      includeCancelled: false,
    });
    expect(from("?show=mine-cancelled", "u1")).toEqual({
      userId: "u1",
      includeCancelled: true,
    });
    expect(from("", "u1")).toBeNull();
    expect(from("?show=nope", "u1")).toBeNull();
    expect(from("?show=mine")).toBeNull();
  });
});

describe("the My events filter", () => {
  async function setUp() {
    const categoryId = await insertCategory();
    await db.insert(user).values([
      { id: "u1", name: "u1", email: "u1@example.com" },
      { id: "u2", name: "u2", email: "u2@example.com" },
    ]);
    const [tier] = await db
      .insert(registrationTiers)
      .values({ categoryId, name: "Attendee", slug: "attendee" })
      .returning({ id: registrationTiers.id });
    const register = async (
      title: string,
      userId: string,
      status: "confirmed" | "cancelled" = "confirmed",
      overrides: Partial<typeof events.$inferInsert> = {},
    ) => {
      const eventId = await insertEvent(
        categoryId,
        title,
        "2020-12-05",
        overrides,
      );
      await db
        .insert(registrations)
        .values({ eventId, tierId: tier.id, userId, status });
    };
    return { categoryId, tierId: tier.id, register };
  }

  const titles = async (includeCancelled = false) =>
    (
      await getCalendarMonth("2020-12", {
        mine: { userId: "u1", includeCancelled },
      })
    ).events
      .map((event) => event.title)
      .sort();

  it("lists only what the member has a part in, unlisted and cancelled events included", async () => {
    const { categoryId, tierId, register } = await setUp();
    await register("Going", "u1");
    await register("Unlisted", "u1", "confirmed", { isPublic: false });
    await register("Called off", "u1", "confirmed", { status: "cancelled" });
    await register("Someone else's", "u2");
    await insertEvent(categoryId, "Not mine", "2020-12-05");
    const applied = await insertEvent(categoryId, "Applied", "2020-12-06");
    await db
      .insert(registrationRequests)
      .values({ eventId: applied, tierId, userId: "u1" });

    expect(await titles()).toEqual([
      "Applied",
      "Called off",
      "Going",
      "Unlisted",
    ]);
  });

  it("includes cancelled RSVPs only when asked", async () => {
    const { register } = await setUp();
    await register("Backed out", "u1", "cancelled");

    expect(await titles()).toEqual([]);
    expect(await titles(true)).toEqual(["Backed out"]);
  });

  it("offers the categories of the member's own events", async () => {
    const { register } = await setUp();
    await register("Unlisted", "u1", "confirmed", { isPublic: false });

    expect(await getListedCategories()).toEqual([]);
    expect(
      await getListedCategories({ userId: "u1", includeCancelled: false }),
    ).toEqual([{ slug: "workshop", name: "Workshop" }]);
  });
});
