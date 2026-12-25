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
import { loader } from "~/routes/events/calendar";
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";
import { userContext } from "~/lib/auth-context";
import {
  eventCategories,
  eventHosts,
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

function makeArgs(eventId: number, userId: string | null) {
  const context = new Map();
  context.set(userContext, userId ? { id: userId, roles: [] } : null);
  return {
    request: new Request(`http://localhost/events/${eventId}/calendar.ics`),
    params: { eventId: String(eventId) },
    context,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

async function insertEvent(isPublic: boolean) {
  const [category] = await db
    .insert(eventCategories)
    .values({ name: "Open Mic", slug: "open-mic" })
    .returning({ id: eventCategories.id });
  const [event] = await db
    .insert(events)
    .values({
      categoryId: category.id,
      originalDate: "2026-06-13",
      ...eventTimes({
        date: "2026-06-13",
        startTime: "19:00:00",
        endTime: "21:00:00",
      }),
      title: "Test Event",
      isPublic,
    })
    .returning();
  return event;
}

describe("events/calendar loader", () => {
  it("404s for an unknown event id", async () => {
    await expect(loader(makeArgs(999999, null))).rejects.toMatchObject({
      status: 404,
    });
  });

  it("returns an .ics file for a public event, even signed out", async () => {
    const event = await insertEvent(true);

    const response = await loader(makeArgs(event.id, null));

    expect(response.headers.get("Content-Type")).toContain("text/calendar");
  });

  it("uses the event's own time zone, not Pacific", async () => {
    const event = await insertEvent(true);
    await db
      .update(events)
      .set({
        timeZone: "Asia/Tokyo",
        ...eventTimes({
          startTime: "19:00",
          endTime: "21:00",
          timeZone: "Asia/Tokyo",
        }),
      })
      .where(eq(events.id, event.id));

    const body = await (await loader(makeArgs(event.id, null))).text();

    // 7-9pm in Tokyo on June 13 is 10:00-12:00 UTC the same day.
    expect(body).toContain("DTSTART:20260613T100000Z");
    expect(body).toContain("DTEND:20260613T120000Z");
  });

  describe("hidden events (#226)", () => {
    it("404s for a signed-out visitor", async () => {
      const event = await insertEvent(false);

      await expect(loader(makeArgs(event.id, null))).rejects.toMatchObject({
        status: 404,
      });
    });

    it("404s for a signed-in member who can't manage the event", async () => {
      const event = await insertEvent(false);
      await db
        .insert(user)
        .values({ id: "u1", name: "u1", email: "u1@example.com" })
        .onConflictDoNothing();

      await expect(loader(makeArgs(event.id, "u1"))).rejects.toMatchObject({
        status: 404,
      });
    });

    it("is downloadable by the event's own host", async () => {
      const event = await insertEvent(false);
      await db
        .insert(user)
        .values({ id: "u1", name: "u1", email: "u1@example.com" })
        .onConflictDoNothing();
      await db.insert(eventHosts).values({ eventId: event.id, userId: "u1" });

      const response = await loader(makeArgs(event.id, "u1"));

      expect(response.headers.get("Content-Type")).toContain("text/calendar");
    });
  });
});

describe("online join details (#387)", () => {
  async function insertOnlineEvent() {
    const event = await insertEvent(true);
    await db
      .update(events)
      .set({
        onlineUrl: "https://zoom.us/j/123",
        onlineInstructions: "Passcode: 4567",
      })
      .where(eq(events.id, event.id));
    await db
      .insert(user)
      .values({ id: "u1", name: "u1", email: "u1@example.com" });
    return event;
  }

  it("leaves the link out of the download for a signed-out visitor", async () => {
    const event = await insertOnlineEvent();

    const body = await (await loader(makeArgs(event.id, null))).text();

    expect(body).not.toContain("zoom.us");
    expect(body).not.toContain("4567");
  });

  it("includes it for a confirmed attendee", async () => {
    const event = await insertOnlineEvent();
    const [category] = await db
      .select({ id: eventCategories.id })
      .from(eventCategories);
    const [tier] = await db
      .insert(registrationTiers)
      .values({ categoryId: category.id, name: "Attendee", slug: "attendee" })
      .returning({ id: registrationTiers.id });
    await db.insert(registrations).values({
      eventId: event.id,
      tierId: tier.id,
      userId: "u1",
      status: "confirmed",
    });

    const body = await (await loader(makeArgs(event.id, "u1"))).text();

    expect(body).toContain("https://zoom.us/j/123");
    expect(body).toContain("Passcode: 4567");
  });
});
