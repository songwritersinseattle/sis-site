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
  eventHosts,
  events,
  eventTierFields,
  registrationRequests,
  registrations,
  registrationTiers,
  user,
} from "~/lib/db/schema";
import { getCardPeople } from "~/lib/events/cardPeople.server";
import { eventTimes } from "~/test/events";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

async function insertUser(name: string) {
  await db.insert(user).values({
    id: name,
    name,
    email: `${name.replaceAll(" ", ".")}@example.com`,
  });
  return name;
}

async function insertTier(
  categoryId: number,
  name: string,
  sortOrder: number,
  overrides: Partial<typeof registrationTiers.$inferInsert> = {},
) {
  const [tier] = await db
    .insert(registrationTiers)
    .values({
      categoryId,
      name,
      slug: name.toLowerCase(),
      sortOrder,
      showNamesOnCards: true,
      ...overrides,
    })
    .returning({ id: registrationTiers.id });
  return tier.id;
}

async function setUp() {
  const [category] = await db
    .insert(eventCategories)
    .values({ name: "Showcase", slug: "showcase" })
    .returning({ id: eventCategories.id });
  const [event] = await db
    .insert(events)
    .values({
      categoryId: category.id,
      originalDate: "2026-12-09",
      ...eventTimes({
        date: "2026-12-09",
        startTime: "19:00:00",
        endTime: "21:00:00",
      }),
      isPublic: true,
    })
    .returning({ id: events.id });
  return {
    categoryId: category.id,
    eventId: event.id,
    rows: [{ categoryId: category.id, event: { eventId: event.id } }],
  };
}

/** A confirmed place in an approval tier, applied for under `stageName`. */
async function addToLineup(eventId: number, tierId: number, stageName: string) {
  const userId = await insertUser(`account of ${stageName}`);
  const [request] = await db
    .insert(registrationRequests)
    .values({
      eventId,
      tierId,
      userId,
      status: "accepted",
      additionalInfo: { answers: { artist: stageName } },
    })
    .returning({ id: registrationRequests.id });
  await db.insert(registrations).values({
    eventId,
    tierId,
    userId,
    requestId: request.id,
    status: "confirmed",
  });
}

async function addArtistNameField(eventId: number, tierId: number) {
  await db.insert(eventTierFields).values({
    eventId,
    tierId,
    slug: "artist",
    label: "Artist name",
    fieldType: "text",
    role: "name",
    sortOrder: 0,
  });
}

describe("getCardPeople", () => {
  it("names hosts, and a lineup under the names people applied with", async () => {
    const { categoryId, eventId, rows } = await setUp();
    await db
      .insert(eventHosts)
      .values({ eventId, userId: await insertUser("Hana Host") });
    const tierId = await insertTier(categoryId, "Performer", 0, {
      requiresApproval: true,
    });
    await addArtistNameField(eventId, tierId);
    await addToLineup(eventId, tierId, "The Larks");

    // Signed out, as on the public front page.
    expect(await getCardPeople(rows, null)).toEqual({
      [eventId]: {
        hosts: ["Hana Host"],
        lineups: [{ tierId, tierName: "Performer", names: ["The Larks"] }],
      },
    });
  });

  it("leaves out tiers that don't have names turned on", async () => {
    const { categoryId, eventId, rows } = await setUp();
    const tierId = await insertTier(categoryId, "Performer", 0, {
      requiresApproval: true,
      showNamesOnCards: false,
    });
    await addArtistNameField(eventId, tierId);
    await addToLineup(eventId, tierId, "The Larks");

    expect((await getCardPeople(rows, "someone"))[eventId].lineups).toEqual([]);
  });

  it("names people who RSVP'd only to signed-in members", async () => {
    const { categoryId, eventId, rows } = await setUp();
    const tierId = await insertTier(categoryId, "Attendee", 0);
    await db.insert(registrations).values([
      {
        eventId,
        tierId,
        userId: await insertUser("Gwen Going"),
        status: "confirmed",
      },
      {
        eventId,
        tierId,
        userId: await insertUser("Will Waitlisted"),
        status: "waitlisted",
      },
    ]);

    expect((await getCardPeople(rows, null))[eventId].lineups).toEqual([]);
    expect((await getCardPeople(rows, "someone"))[eventId].lineups).toEqual([
      { tierId, tierName: "Attendee", names: ["Gwen Going"] },
    ]);
  });
});
