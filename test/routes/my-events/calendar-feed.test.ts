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
import { loader } from "~/routes/my-events/calendar-feed";
import {
  calendarFeedTokens,
  eventCategories,
  events,
  registrationTiers,
  registrations,
  user,
} from "~/lib/db/schema";
import { eventTimes } from "~/test/events";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

function makeLoaderArgs(token: string, origin = "https://staging.example.com") {
  return {
    request: new Request(`${origin}/my-events/${token}/calendar.ics`),
    params: { token },
    context: new Map(),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

async function insertUser(id = "u1") {
  await db
    .insert(user)
    .values({ id, name: "Alice", email: `${id}@example.com` });
  return id;
}

async function insertCategoryAndTier() {
  const [category] = await db
    .insert(eventCategories)
    .values({ name: "Open Mic", slug: "open-mic" })
    .returning({ id: eventCategories.id });
  const [tier] = await db
    .insert(registrationTiers)
    .values({ categoryId: category.id, name: "Attendee", slug: "attendee" })
    .returning({ id: registrationTiers.id });
  return { categoryId: category.id, tierId: tier.id };
}

async function insertEvent(categoryId: number, date: string) {
  const [event] = await db
    .insert(events)
    .values({
      categoryId,
      originalDate: date,
      ...eventTimes({ date, startTime: "19:00:00", endTime: "21:00:00" }),
      title: "Open Mic Night",
    })
    .returning({ id: events.id });
  return event.id;
}

describe("calendar-feed loader", () => {
  it("returns 404 for an unknown token", async () => {
    await expect(loader(makeLoaderArgs("nonexistent"))).rejects.toMatchObject({
      status: 404,
    });
  });

  it("returns an ics feed of the token owner's active registrations", async () => {
    const userId = await insertUser();
    await db.insert(calendarFeedTokens).values({ userId, token: "abc123" });
    const { categoryId, tierId } = await insertCategoryAndTier();
    const eventId = await insertEvent(categoryId, "2999-06-13");
    await db
      .insert(registrations)
      .values({ eventId, tierId, userId, status: "confirmed" });

    const response = await loader(makeLoaderArgs("abc123"));

    expect(response.headers.get("Content-Type")).toBe(
      "text/calendar; charset=utf-8",
    );
    const body = await response.text();
    expect(body).toContain("BEGIN:VCALENDAR");
    expect(body).toContain("SUMMARY:Open Mic Night");
    expect(body).toContain(`URL:https://staging.example.com/events/${eventId}`);
  });

  it("builds event URLs from the request's own origin, not a hardcoded host", async () => {
    const userId = await insertUser();
    await db.insert(calendarFeedTokens).values({ userId, token: "abc123" });
    const { categoryId, tierId } = await insertCategoryAndTier();
    const eventId = await insertEvent(categoryId, "2999-06-13");
    await db
      .insert(registrations)
      .values({ eventId, tierId, userId, status: "confirmed" });

    const response = await loader(
      makeLoaderArgs("abc123", "http://localhost:5199"),
    );
    const body = await response.text();

    expect(body).toContain(`URL:http://localhost:5199/events/${eventId}`);
  });

  it("excludes cancelled registrations from the feed", async () => {
    const userId = await insertUser();
    await db.insert(calendarFeedTokens).values({ userId, token: "abc123" });
    const { categoryId, tierId } = await insertCategoryAndTier();
    const eventId = await insertEvent(categoryId, "2999-06-13");
    await db
      .insert(registrations)
      .values({ eventId, tierId, userId, status: "cancelled" });

    const response = await loader(makeLoaderArgs("abc123"));
    const body = await response.text();

    expect(body).not.toContain("SUMMARY:Open Mic Night");
  });
});
