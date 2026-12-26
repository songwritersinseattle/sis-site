import { afterAll, afterEach, beforeAll, beforeEach } from "vitest";
import { describe, expect, it } from "vitest";
import { readDbContext } from "~/lib/db-context";
import { userContext } from "~/lib/auth-context";
import {
  eventCategories,
  eventSeries,
  events,
  eventTierSettings,
  registrationRequests,
  registrations,
  registrationTiers,
  seriesTierDefaults,
} from "~/lib/db/schema";
import { loader as pastLoader } from "~/routes/series/past";
import { loader as upcomingLoader } from "~/routes/series/upcoming";
import {
  db,
  insertTestUser,
  resetDb,
  rollbackDb,
  setupDb,
  teardownDb,
} from "~/test/db";
import { eventTimes } from "~/test/events";
import { recurrenceColumnsFor } from "~/test/recurrence";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

async function insertSeries(slug: string, categoryId?: number) {
  const [series] = await db
    .insert(eventSeries)
    .values({
      name: slug,
      slug,
      categoryId,
      ...recurrenceColumnsFor("FREQ=MONTHLY;BYDAY=1TU"),
    })
    .returning();
  return series!;
}

async function insertEvent(seriesId: number, title: string, date: string) {
  const [event] = await db
    .insert(events)
    .values({
      seriesId,
      title,
      isPublic: true,
      originalDate: date,
      ...eventTimes({ date }),
    })
    .returning();
  return event!;
}

/** A series with one future event and a performer tier of this capacity. */
async function insertRoster(capacity: number) {
  const [category] = await db
    .insert(eventCategories)
    .values({ name: "Showcase", slug: "showcase" })
    .returning();
  const series = await insertSeries("roster", category!.id);
  const event = await insertEvent(series.id, "Show", "2099-01-06");
  const [tier] = await db
    .insert(registrationTiers)
    .values({ categoryId: category!.id, slug: "performer", name: "Performer" })
    .returning();
  await db.insert(seriesTierDefaults).values({
    seriesId: series.id,
    tierId: tier!.id,
    defaultCapacity: capacity,
  });
  return { eventId: event.id, tierId: tier!.id };
}

async function insertRequest(
  { eventId, tierId }: { eventId: number; tierId: number },
  status: "pending" | "confirmed",
) {
  const [request] = await db
    .insert(registrationRequests)
    .values({
      eventId,
      tierId,
      status: status === "confirmed" ? "accepted" : "pending",
      additionalInfo: {},
    })
    .returning();
  if (status === "confirmed") {
    await db.insert(registrations).values({
      eventId,
      tierId,
      requestId: request!.id,
      userId: await insertTestUser(),
      status,
    });
  }
}

const rosterOf = async (eventId: number) =>
  (await upcomingLoader(args("roster"))).rosterStatuses[eventId];

function args(slug: string) {
  return {
    request: new Request(`http://localhost/series/${slug}`),
    params: { slug },
    context: new Map<unknown, unknown>([
      [readDbContext, db],
      [userContext, null],
    ]),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

describe("series event tabs", () => {
  it("list only this series' events, split into upcoming and past", async () => {
    const mine = await insertSeries("mine");
    const other = await insertSeries("other");
    await insertEvent(mine.id, "Later", "2099-01-06");
    await insertEvent(mine.id, "Earlier", "2000-01-04");
    await insertEvent(other.id, "Elsewhere later", "2099-01-13");
    await insertEvent(other.id, "Elsewhere earlier", "2000-01-11");

    const upcoming = await upcomingLoader(args("mine"));
    const past = await pastLoader(args("mine"));

    expect(upcoming.rows.map(({ event }) => event.title)).toEqual(["Later"]);
    expect(past.rows.map(({ event }) => event.title)).toEqual(["Earlier"]);
    expect(past.pageCount).toBe(1);
  });

  it("is not found for a series that doesn't exist", async () => {
    await expect(upcomingLoader(args("nope"))).rejects.toMatchObject({
      status: 404,
    });
  });
});

describe("roster status on an upcoming card", () => {
  it("says full once confirmed performers reach capacity", async () => {
    const roster = await insertRoster(1);
    await insertRequest(roster, "confirmed");

    expect(await rosterOf(roster.eventId)).toBe("full");
  });

  it("says limited when pending applications would fill it", async () => {
    const roster = await insertRoster(1);
    await insertRequest(roster, "pending");

    expect(await rosterOf(roster.eventId)).toBe("limited");
  });

  it("goes by the event's own capacity over the series default", async () => {
    const roster = await insertRoster(8);
    await insertRequest(roster, "confirmed");
    await db.insert(eventTierSettings).values({ ...roster, capacity: 1 });

    expect(await rosterOf(roster.eventId)).toBe("full");
  });

  it("says nothing while there's room", async () => {
    const roster = await insertRoster(2);
    await insertRequest(roster, "confirmed");

    expect(await rosterOf(roster.eventId)).toBeUndefined();
  });
});
