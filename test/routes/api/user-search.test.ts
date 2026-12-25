import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { loader } from "~/routes/api/user-search";
import { userContext } from "~/lib/auth-context";
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";
import {
  eventCategories,
  eventHosts,
  events,
  eventSeries,
  eventSeriesHosts,
  user,
} from "~/lib/db/schema";
import { eventTimes } from "~/test/events";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

function makeArgs(
  query: string,
  currentUser: { id: string; roles?: string[] } | null,
) {
  const context = new Map();
  context.set(
    userContext,
    currentUser ? { ...currentUser, roles: currentUser.roles ?? [] } : null,
  );
  return {
    request: new Request(
      `http://localhost/api/user-search?q=${encodeURIComponent(query)}`,
    ),
    params: {},
    context,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

async function insertUser(id: string, name: string, email: string) {
  await db.insert(user).values({ id, name, email });
}

async function insertSeries() {
  const [category] = await db
    .insert(eventCategories)
    .values({ name: "Open Mic", slug: "open-mic" })
    .returning({ id: eventCategories.id });
  const [series] = await db
    .insert(eventSeries)
    .values({
      name: "Test Series",
      categoryId: category.id,
      startTime: "19:00:00",
      endTime: "21:00:00",
    })
    .returning({ id: eventSeries.id });
  return series.id;
}

async function insertEvent(seriesId: number) {
  const [event] = await db
    .insert(events)
    .values({
      seriesId,
      originalDate: "2026-06-13",
      ...eventTimes({
        date: "2026-06-13",
        startTime: "19:00:00",
        endTime: "21:00:00",
      }),
    })
    .returning({ id: events.id });
  return event.id;
}

describe("api/user-search loader", () => {
  it("throws 403 for a signed-out visitor", async () => {
    await expect(loader(makeArgs("chris", null))).rejects.toMatchObject({
      status: 403,
    });
  });

  it("throws 403 for a signed-in member who is neither admin nor host of anything", async () => {
    await expect(
      loader(makeArgs("chris", { id: "u1", roles: [] })),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("returns matching results with email for a superadmin", async () => {
    await insertUser("u1", "Chris Example", "chris@example.com");

    const response = await loader(
      makeArgs("chris", { id: "admin1", roles: ["superadmin"] }),
    );
    const json = await response.json();

    expect(json.results).toEqual([
      {
        id: "u1",
        name: "Chris Example",
        email: "chris@example.com",
        image: null,
      },
    ]);
  });

  it("returns matching results with email for a showcase_request_admin", async () => {
    await insertUser("u1", "Chris Example", "chris@example.com");

    const response = await loader(
      makeArgs("chris", { id: "admin1", roles: ["showcase_request_admin"] }),
    );
    const json = await response.json();

    expect(json.results).toEqual([
      {
        id: "u1",
        name: "Chris Example",
        email: "chris@example.com",
        image: null,
      },
    ]);
  });

  it("returns matching results without email for an event host", async () => {
    await insertUser("u1", "Chris Example", "chris@example.com");
    await insertUser("host1", "Host One", "host1@example.com");
    const seriesId = await insertSeries();
    const eventId = await insertEvent(seriesId);
    await db.insert(eventHosts).values({ eventId, userId: "host1" });

    const response = await loader(
      makeArgs("chris", { id: "host1", roles: [] }),
    );
    const json = await response.json();

    expect(json.results).toEqual([
      { id: "u1", name: "Chris Example", image: null },
    ]);
  });

  it("returns matching results without email for a series host", async () => {
    await insertUser("u1", "Chris Example", "chris@example.com");
    await insertUser("host1", "Host One", "host1@example.com");
    const seriesId = await insertSeries();
    await db.insert(eventSeriesHosts).values({ seriesId, userId: "host1" });

    const response = await loader(
      makeArgs("chris", { id: "host1", roles: [] }),
    );
    const json = await response.json();

    expect(json.results).toEqual([
      { id: "u1", name: "Chris Example", image: null },
    ]);
  });
});
