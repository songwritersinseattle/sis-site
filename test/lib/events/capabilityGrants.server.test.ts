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
  addScopedCapabilityGrant,
  addScopedCapabilityGrantByEmail,
  addScopedCapabilityGrantByUserId,
  getScopedCapabilityGrantsTable,
  parseCapabilities,
  removeCapabilityGrant,
} from "~/lib/events/capabilityGrants.server";
import { eventCategories, eventSeries, events, user } from "~/lib/db/schema";
import { eventTimes } from "~/test/events";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

let categoryCounter = 0;

async function insertCategory() {
  categoryCounter += 1;
  const [category] = await db
    .insert(eventCategories)
    .values({
      name: `Test Category ${categoryCounter}`,
      slug: `test-category-${categoryCounter}`,
    })
    .returning({ id: eventCategories.id });
  return category.id;
}

async function insertSeries(categoryId: number) {
  const [series] = await db
    .insert(eventSeries)
    .values({
      name: "Test Series",
      categoryId,
      startTime: "19:00:00",
      endTime: "21:00:00",
    })
    .returning({ id: eventSeries.id });
  return series.id;
}

async function insertEvent(seriesId: number, originalDate = "2026-06-13") {
  const [event] = await db
    .insert(events)
    .values({
      seriesId,
      originalDate,
      ...eventTimes({
        date: originalDate,
        startTime: "19:00:00",
        endTime: "21:00:00",
      }),
    })
    .returning({ id: events.id });
  return event.id;
}

async function insertUser(id: string, email: string) {
  await db.insert(user).values({ id, email, name: id });
}

describe("getScopedCapabilityGrantsTable / addScopedCapabilityGrantByEmail — event scope", () => {
  it("returns one row per person with every capability they hold", async () => {
    const categoryId = await insertCategory();
    const seriesId = await insertSeries(categoryId);
    const eventId = await insertEvent(seriesId);
    await insertUser("u1", "both@example.com");

    await addScopedCapabilityGrantByEmail(
      "review_applications",
      "event",
      eventId,
      "both@example.com",
    );
    await addScopedCapabilityGrantByEmail(
      "manage_events",
      "event",
      eventId,
      "both@example.com",
    );
    const rows = await getScopedCapabilityGrantsTable("event", eventId);

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      userId: "u1",
      name: "u1",
      email: "both@example.com",
    });
    expect(Object.keys(rows[0].grants).sort()).toEqual([
      "manage_events",
      "review_applications",
    ]);
    expect(typeof rows[0].grants.review_applications).toBe("number");
    expect(typeof rows[0].grants.manage_events).toBe("number");
  });

  it("returns a separate row per person, each with only their own capabilities", async () => {
    const categoryId = await insertCategory();
    const seriesId = await insertSeries(categoryId);
    const eventId = await insertEvent(seriesId);
    await insertUser("reviewer1", "reviewer@example.com");
    await insertUser("manager1", "manager@example.com");
    await addScopedCapabilityGrantByEmail(
      "review_applications",
      "event",
      eventId,
      "reviewer@example.com",
    );
    await addScopedCapabilityGrantByEmail(
      "manage_events",
      "event",
      eventId,
      "manager@example.com",
    );

    const rows = await getScopedCapabilityGrantsTable("event", eventId);
    const byUserId = new Map(rows.map((r) => [r.userId, r]));

    expect(Object.keys(byUserId.get("reviewer1")!.grants)).toEqual([
      "review_applications",
    ]);
    expect(Object.keys(byUserId.get("manager1")!.grants)).toEqual([
      "manage_events",
    ]);
  });

  it("returns an empty list for an event with no grants", async () => {
    const categoryId = await insertCategory();
    const seriesId = await insertSeries(categoryId);
    const eventId = await insertEvent(seriesId);
    expect(await getScopedCapabilityGrantsTable("event", eventId)).toEqual([]);
  });

  it("does not return a grant scoped to a different event", async () => {
    const categoryId = await insertCategory();
    const seriesId = await insertSeries(categoryId);
    const eventId = await insertEvent(seriesId, "2026-06-13");
    const otherEventId = await insertEvent(seriesId, "2026-06-20");
    await insertUser("u1", "reviewer@example.com");
    await addScopedCapabilityGrantByEmail(
      "review_applications",
      "event",
      otherEventId,
      "reviewer@example.com",
    );

    expect(await getScopedCapabilityGrantsTable("event", eventId)).toEqual([]);
  });

  it("does not return a series-scoped grant on the same series", async () => {
    const categoryId = await insertCategory();
    const seriesId = await insertSeries(categoryId);
    const eventId = await insertEvent(seriesId);
    await insertUser("u1", "reviewer@example.com");
    await addScopedCapabilityGrantByEmail(
      "review_applications",
      "series",
      seriesId,
      "reviewer@example.com",
    );

    expect(await getScopedCapabilityGrantsTable("event", eventId)).toEqual([]);
  });

  it("errors when no user has that email", async () => {
    const categoryId = await insertCategory();
    const seriesId = await insertSeries(categoryId);
    const eventId = await insertEvent(seriesId);

    const result = await addScopedCapabilityGrantByEmail(
      "review_applications",
      "event",
      eventId,
      "nobody@example.com",
    );
    expect(result).toEqual({
      error: "No account found with email nobody@example.com",
    });
  });

  it("throws when the user already holds this exact grant (fails loud, no silent no-op)", async () => {
    const categoryId = await insertCategory();
    const seriesId = await insertSeries(categoryId);
    const eventId = await insertEvent(seriesId);
    await insertUser("u1", "reviewer@example.com");
    await addScopedCapabilityGrantByEmail(
      "review_applications",
      "event",
      eventId,
      "reviewer@example.com",
    );

    await expect(
      addScopedCapabilityGrantByEmail(
        "review_applications",
        "event",
        eventId,
        "reviewer@example.com",
      ),
    ).rejects.toThrow(/capability_grants/);
  });
});

describe("getScopedCapabilityGrantsTable / addScopedCapabilityGrantByEmail — series scope", () => {
  it("returns series-scoped grants joined with user details", async () => {
    const categoryId = await insertCategory();
    const seriesId = await insertSeries(categoryId);
    await insertUser("u1", "reviewer@example.com");

    await addScopedCapabilityGrantByEmail(
      "review_applications",
      "series",
      seriesId,
      "reviewer@example.com",
    );
    const rows = await getScopedCapabilityGrantsTable("series", seriesId);

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      userId: "u1",
      email: "reviewer@example.com",
    });
  });

  it("errors when no user has that email", async () => {
    const categoryId = await insertCategory();
    const seriesId = await insertSeries(categoryId);
    const result = await addScopedCapabilityGrantByEmail(
      "review_applications",
      "series",
      seriesId,
      "nobody@example.com",
    );
    expect(result).toEqual({
      error: "No account found with email nobody@example.com",
    });
  });
});

describe("getScopedCapabilityGrantsTable / addScopedCapabilityGrantByEmail — category scope", () => {
  it("returns category-scoped grants joined with user details", async () => {
    const categoryId = await insertCategory();
    await insertUser("u1", "reviewer@example.com");

    await addScopedCapabilityGrantByEmail(
      "manage_events",
      "category",
      categoryId,
      "reviewer@example.com",
    );
    const rows = await getScopedCapabilityGrantsTable("category", categoryId);

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      userId: "u1",
      email: "reviewer@example.com",
    });
  });

  it("does not return a grant scoped to a different category", async () => {
    const categoryId = await insertCategory();
    const otherCategoryId = await insertCategory();
    await insertUser("u1", "reviewer@example.com");
    await addScopedCapabilityGrantByEmail(
      "manage_events",
      "category",
      otherCategoryId,
      "reviewer@example.com",
    );

    expect(
      await getScopedCapabilityGrantsTable("category", categoryId),
    ).toEqual([]);
  });
});

describe("removeCapabilityGrant", () => {
  it("removes the grant", async () => {
    const categoryId = await insertCategory();
    const seriesId = await insertSeries(categoryId);
    const eventId = await insertEvent(seriesId);
    await insertUser("u1", "reviewer@example.com");
    await addScopedCapabilityGrantByEmail(
      "review_applications",
      "event",
      eventId,
      "reviewer@example.com",
    );
    const [row] = await getScopedCapabilityGrantsTable("event", eventId);

    await removeCapabilityGrant(row.grants.review_applications!);

    expect(await getScopedCapabilityGrantsTable("event", eventId)).toEqual([]);
  });

  it("is a no-op for a grant id that doesn't exist", async () => {
    await expect(removeCapabilityGrant(999999)).resolves.toEqual({
      ok: true,
    });
  });
});

// Sanity check that inserting the same capability at two different scopes
// for the same user is allowed (the unique index is on all four columns
// together, not just userId+capability).
describe("scope isolation", () => {
  it("lets the same user hold both an event-scoped and a series-scoped grant", async () => {
    const categoryId = await insertCategory();
    const seriesId = await insertSeries(categoryId);
    const eventId = await insertEvent(seriesId);
    await insertUser("u1", "reviewer@example.com");

    await addScopedCapabilityGrantByEmail(
      "review_applications",
      "event",
      eventId,
      "reviewer@example.com",
    );
    await addScopedCapabilityGrantByEmail(
      "review_applications",
      "series",
      seriesId,
      "reviewer@example.com",
    );

    expect(await getScopedCapabilityGrantsTable("event", eventId)).toHaveLength(
      1,
    );
    expect(
      await getScopedCapabilityGrantsTable("series", seriesId),
    ).toHaveLength(1);
  });
});

describe("parseCapabilities", () => {
  it("parses a single capability", () => {
    expect(parseCapabilities("review_applications")).toEqual([
      "review_applications",
    ]);
  });

  it("parses a comma-separated list of capabilities", () => {
    expect(parseCapabilities("review_applications,manage_events")).toEqual([
      "review_applications",
      "manage_events",
    ]);
  });

  it("returns an empty list for null or empty input", () => {
    expect(parseCapabilities(null)).toEqual([]);
    expect(parseCapabilities("")).toEqual([]);
  });

  it("throws a 400 Response for an unknown capability", () => {
    expect(() => parseCapabilities("not_a_real_capability")).toThrow(Response);
  });

  it("throws a 400 Response if any value in the list is invalid", () => {
    expect(() => parseCapabilities("review_applications,bogus")).toThrow(
      Response,
    );
  });
});

describe("addScopedCapabilityGrantByUserId", () => {
  it("grants the capability to the given userId", async () => {
    const categoryId = await insertCategory();
    const seriesId = await insertSeries(categoryId);
    const eventId = await insertEvent(seriesId);
    await insertUser("u1", "reviewer@example.com");

    const result = await addScopedCapabilityGrantByUserId(
      "review_applications",
      "event",
      eventId,
      "u1",
    );

    expect(result).toEqual({ ok: true });
    const rows = await getScopedCapabilityGrantsTable("event", eventId);
    expect(rows).toMatchObject([{ userId: "u1" }]);
  });

  it("throws when the user already holds this exact grant (fails loud, no silent no-op)", async () => {
    const categoryId = await insertCategory();
    const seriesId = await insertSeries(categoryId);
    const eventId = await insertEvent(seriesId);
    await insertUser("u1", "reviewer@example.com");
    await addScopedCapabilityGrantByUserId(
      "review_applications",
      "event",
      eventId,
      "u1",
    );

    await expect(
      addScopedCapabilityGrantByUserId(
        "review_applications",
        "event",
        eventId,
        "u1",
      ),
    ).rejects.toThrow(/capability_grants/);
  });

  it("throws when the userId doesn't reference a real user", async () => {
    const categoryId = await insertCategory();
    const seriesId = await insertSeries(categoryId);
    const eventId = await insertEvent(seriesId);

    await expect(
      addScopedCapabilityGrantByUserId(
        "review_applications",
        "event",
        eventId,
        "nonexistent-user-id",
      ),
    ).rejects.toThrow(/capability_grants/);
  });
});

describe("addScopedCapabilityGrant", () => {
  it("dispatches to addScopedCapabilityGrantByUserId when given a userId", async () => {
    const categoryId = await insertCategory();
    const seriesId = await insertSeries(categoryId);
    const eventId = await insertEvent(seriesId);
    await insertUser("u1", "reviewer@example.com");

    const result = await addScopedCapabilityGrant(
      "review_applications",
      "event",
      eventId,
      { userId: "u1" },
    );

    expect(result).toEqual({ ok: true });
    const rows = await getScopedCapabilityGrantsTable("event", eventId);
    expect(rows).toMatchObject([{ userId: "u1" }]);
  });

  it("dispatches to addScopedCapabilityGrantByEmail when given an email", async () => {
    const categoryId = await insertCategory();
    const seriesId = await insertSeries(categoryId);
    const eventId = await insertEvent(seriesId);
    await insertUser("u1", "reviewer@example.com");

    const result = await addScopedCapabilityGrant(
      "review_applications",
      "event",
      eventId,
      { email: "reviewer@example.com" },
    );

    expect(result).toEqual({ ok: true });
    const rows = await getScopedCapabilityGrantsTable("event", eventId);
    expect(rows).toMatchObject([{ userId: "u1" }]);
  });

  it("returns an error for an email with no matching account", async () => {
    const categoryId = await insertCategory();
    const seriesId = await insertSeries(categoryId);
    const eventId = await insertEvent(seriesId);

    const result = await addScopedCapabilityGrant(
      "review_applications",
      "event",
      eventId,
      { email: "nobody@example.com" },
    );

    expect(result).toEqual({
      error: "No account found with email nobody@example.com",
    });
  });
});
