import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { loader } from "~/routes/events/month-calendar";
import { monthOfDate } from "~/lib/events/calendarMonth";
import { todayInZone } from "~/lib/dateFormat";
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";
import {
  eventCategories,
  events,
  registrations,
  registrationTiers,
} from "~/lib/db/schema";
import { insertUser, makeLoaderArgs } from "../my-events/testFixtures";
import { eventTimes } from "~/test/events";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

function makeArgs(query = "") {
  return {
    request: new Request(`http://localhost/events/calendar${query}`),
    params: {},
    context: new Map(),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

async function insertEvent(title: string, date: string, categorySlug?: string) {
  const slug = categorySlug ?? title.toLowerCase().replace(/\s+/g, "-");
  const [category] = await db
    .insert(eventCategories)
    .values({ name: slug, slug })
    .onConflictDoUpdate({ target: eventCategories.slug, set: { name: slug } })
    .returning({ id: eventCategories.id });
  const [event] = await db
    .insert(events)
    .values({
      categoryId: category.id,
      originalDate: date,
      ...eventTimes({ date, startTime: "19:00:00", endTime: "21:00:00" }),
      title,
      isPublic: true,
    })
    .returning({ id: events.id });
  return { eventId: event.id, categoryId: category.id };
}

async function register(
  userId: string,
  { eventId, categoryId }: { eventId: number; categoryId: number },
  status: "confirmed" | "cancelled",
) {
  await insertUser(userId);
  const [tier] = await db
    .insert(registrationTiers)
    .values({ categoryId, name: "Attendee", slug: "attendee" })
    .returning({ id: registrationTiers.id });
  await db
    .insert(registrations)
    .values({ eventId, tierId: tier.id, userId, status });
}

describe("events/month-calendar loader", () => {
  it("loads the requested month, past or not", async () => {
    await insertEvent("Before", "2020-10-31");
    await insertEvent("In first month", "2020-11-15");
    await insertEvent("In second month", "2020-12-06"); // past the grid
    await insertEvent("After", "2021-01-01");

    const result = await loader(makeArgs("?month=2020-11"));

    expect(result.month).toBe("2020-11");
    expect(result.events.map((e) => e.title)).toEqual(["In first month"]);
  });

  it("defaults to this month (Pacific) when none is given", async () => {
    const result = await loader(makeArgs());

    expect(result.month).toBe(monthOfDate(todayInZone()));
  });

  it("treats a malformed month as the default rather than failing", async () => {
    const result = await loader(makeArgs("?month=garbage"));

    expect(result.month).toBe(monthOfDate(todayInZone()));
  });

  it("says where the signed-in member stands, leaving out cancellations and other people's", async () => {
    const going = await insertEvent("Going", "2020-11-15");
    const cancelled = await insertEvent("Cancelled", "2020-11-16");
    const theirs = await insertEvent("Theirs", "2020-11-17");
    await register("u1", going, "confirmed");
    await register("u1", cancelled, "cancelled");
    await register("u2", theirs, "confirmed");
    const url = "http://localhost/events?month=2020-11";

    const result = await loader(makeLoaderArgs("u1", url));

    expect(result.standings).toEqual({ [going.eventId]: "confirmed" });
    expect((await loader(makeArgs("?month=2020-11"))).standings).toEqual({});
  });

  it("narrows to ?category=", async () => {
    await insertEvent("A workshop", "2020-11-15", "workshop");
    await insertEvent("A showcase", "2020-11-16", "showcase");

    const result = await loader(makeArgs("?month=2020-11&category=showcase"));

    expect(result.events.map((e) => e.title)).toEqual(["A showcase"]);
  });
});
