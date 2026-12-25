import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { RouterContextProvider } from "react-router";
import { eq } from "drizzle-orm";
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";
import {
  assertCanReviewRequest,
  buildEventAbility,
  buildSeriesAbility,
  getEventAbility,
  getEventReviewers,
  getSeriesAbility,
  getNotifiableEventReviewers,
} from "~/lib/events/eventAbility.server";
import {
  capabilityGrants,
  eventCategories,
  eventHosts,
  eventSeries,
  eventSeriesHosts,
  events,
  registrationRequests,
  registrationTiers,
  registrations,
  user,
} from "~/lib/db/schema";
import { setEnabledNotificationTypes } from "~/lib/notifications.server";
import { eventTimes } from "~/test/events";
import { userContext } from "~/lib/auth-context";
import { loadEvent } from "~/lib/events/loadEvent.server";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

type Viewer = { id: string; roles: string[] } | null;

// The scenarios below were written against canManageEvent and friends; these
// ask the same questions of the abilities that replaced them.
async function canManageEvent(viewer: Viewer, eventId: number) {
  const ability = await buildEventAbility(viewer, eventId);
  return ability.canOne("manage", "Event", { id: eventId });
}

async function canManageSeries(viewer: Viewer, seriesId: number) {
  const ability = await buildSeriesAbility(viewer, seriesId);
  return ability.canOne("manage", "EventSeries", { id: seriesId });
}

async function canReviewEvent(viewer: Viewer, eventId: number) {
  const ability = await buildEventAbility(viewer, eventId);
  return ability.canOne("review", "RegistrationRequest", { eventId });
}

async function canReviewApplication(viewer: Viewer, requestId: number) {
  const request = await db.query.registrationRequests.findFirst({
    where: eq(registrationRequests.id, requestId),
  });
  if (!request) return false;
  return canReviewEvent(viewer, request.eventId);
}

async function insertCategory(hostReviewDefault: "allowed" | "restricted") {
  const [category] = await db
    .insert(eventCategories)
    .values({
      name: hostReviewDefault === "allowed" ? "Open Mic" : "Showcase",
      slug: hostReviewDefault === "allowed" ? "open-mic" : "showcase-test",
      hostReviewDefault,
    })
    .returning();
  return category;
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
    .returning();
  return series;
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
    .returning();
  return event;
}

async function insertUser(id: string) {
  await db
    .insert(user)
    .values({ id, name: id, email: `${id}@example.com` })
    .onConflictDoNothing();
}

async function insertRequest(eventId: number, categoryId: number) {
  const [tier] = await db
    .insert(registrationTiers)
    .values({
      categoryId,
      name: "Performer",
      slug: "performer",
      requiresApproval: true,
    })
    .returning();
  const [request] = await db
    .insert(registrationRequests)
    .values({
      eventId,
      tierId: tier.id,
      userId: null,
      status: "pending",
      additionalInfo: { answers: {} },
    })
    .returning();
  return request;
}

describe("canReviewEvent", () => {
  it("denies a logged-out viewer", async () => {
    const category = await insertCategory("allowed");
    const series = await insertSeries(category.id);
    const event = await insertEvent(series.id);
    expect(await canReviewEvent(null, event.id)).toBe(false);
  });

  it("allows superadmin regardless of category or host status", async () => {
    const category = await insertCategory("restricted");
    const series = await insertSeries(category.id);
    const event = await insertEvent(series.id);
    expect(
      await canReviewEvent({ id: "admin1", roles: ["superadmin"] }, event.id),
    ).toBe(true);
  });

  it("allows showcase_request_admin regardless of category or host status", async () => {
    const category = await insertCategory("restricted");
    const series = await insertSeries(category.id);
    const event = await insertEvent(series.id);
    expect(
      await canReviewEvent(
        { id: "admin1", roles: ["showcase_request_admin"] },
        event.id,
      ),
    ).toBe(true);
  });

  it("allows an event host by default when the category allows host review", async () => {
    const category = await insertCategory("allowed");
    const series = await insertSeries(category.id);
    const event = await insertEvent(series.id);
    await insertUser("host1");
    await db.insert(eventHosts).values({ eventId: event.id, userId: "host1" });

    expect(await canReviewEvent({ id: "host1", roles: [] }, event.id)).toBe(
      true,
    );
  });

  it("allows a series host by default when the category allows host review", async () => {
    const category = await insertCategory("allowed");
    const series = await insertSeries(category.id);
    const event = await insertEvent(series.id);
    await insertUser("host1");
    await db
      .insert(eventSeriesHosts)
      .values({ seriesId: series.id, userId: "host1" });

    expect(await canReviewEvent({ id: "host1", roles: [] }, event.id)).toBe(
      true,
    );
  });

  it("denies a host when the category restricts host review", async () => {
    const category = await insertCategory("restricted");
    const series = await insertSeries(category.id);
    const event = await insertEvent(series.id);
    await insertUser("host1");
    await db.insert(eventHosts).values({ eventId: event.id, userId: "host1" });

    expect(await canReviewEvent({ id: "host1", roles: [] }, event.id)).toBe(
      false,
    );
  });

  it("denies a non-host with no grant", async () => {
    const category = await insertCategory("allowed");
    const series = await insertSeries(category.id);
    const event = await insertEvent(series.id);
    await insertUser("rando");

    expect(await canReviewEvent({ id: "rando", roles: [] }, event.id)).toBe(
      false,
    );
  });

  it("allows a host of a restricted category who holds a global review_applications grant", async () => {
    const category = await insertCategory("restricted");
    const series = await insertSeries(category.id);
    const event = await insertEvent(series.id);
    await insertUser("host1");
    await db.insert(eventHosts).values({ eventId: event.id, userId: "host1" });
    await db.insert(capabilityGrants).values({
      userId: "host1",
      capability: "review_applications",
      scopeType: "global",
      scopeId: null,
    });

    expect(await canReviewEvent({ id: "host1", roles: [] }, event.id)).toBe(
      true,
    );
  });

  it("allows a grant scoped to this event's category", async () => {
    const category = await insertCategory("restricted");
    const series = await insertSeries(category.id);
    const event = await insertEvent(series.id);
    await insertUser("reviewer1");
    await db.insert(capabilityGrants).values({
      userId: "reviewer1",
      capability: "review_applications",
      scopeType: "category",
      scopeId: category.id,
    });

    expect(await canReviewEvent({ id: "reviewer1", roles: [] }, event.id)).toBe(
      true,
    );
  });

  it("allows a grant scoped to this event's series", async () => {
    const category = await insertCategory("restricted");
    const series = await insertSeries(category.id);
    const event = await insertEvent(series.id);
    await insertUser("reviewer1");
    await db.insert(capabilityGrants).values({
      userId: "reviewer1",
      capability: "review_applications",
      scopeType: "series",
      scopeId: series.id,
    });

    expect(await canReviewEvent({ id: "reviewer1", roles: [] }, event.id)).toBe(
      true,
    );
  });

  it("allows a grant scoped to this exact event", async () => {
    const category = await insertCategory("restricted");
    const series = await insertSeries(category.id);
    const event = await insertEvent(series.id);
    await insertUser("reviewer1");
    await db.insert(capabilityGrants).values({
      userId: "reviewer1",
      capability: "review_applications",
      scopeType: "event",
      scopeId: event.id,
    });

    expect(await canReviewEvent({ id: "reviewer1", roles: [] }, event.id)).toBe(
      true,
    );
  });

  it("does not honor a grant scoped to a different category/series/event", async () => {
    const category = await insertCategory("restricted");
    const series = await insertSeries(category.id);
    const event = await insertEvent(series.id);
    const otherCategory = await insertCategory("allowed");
    const otherSeries = await insertSeries(otherCategory.id);
    const otherEvent = await insertEvent(otherSeries.id);
    await insertUser("reviewer1");
    await db.insert(capabilityGrants).values([
      {
        userId: "reviewer1",
        capability: "review_applications",
        scopeType: "category",
        scopeId: otherCategory.id,
      },
      {
        userId: "reviewer1",
        capability: "review_applications",
        scopeType: "series",
        scopeId: otherSeries.id,
      },
      {
        userId: "reviewer1",
        capability: "review_applications",
        scopeType: "event",
        scopeId: otherEvent.id,
      },
    ]);

    expect(await canReviewEvent({ id: "reviewer1", roles: [] }, event.id)).toBe(
      false,
    );
  });
});

describe("canReviewApplication", () => {
  it("resolves the request's own event rather than trusting a caller-supplied eventId", async () => {
    const category = await insertCategory("restricted");
    const series = await insertSeries(category.id);
    const event = await insertEvent(series.id);
    const request = await insertRequest(event.id, category.id);
    await insertUser("host1");
    await db.insert(eventHosts).values({ eventId: event.id, userId: "host1" });

    // Restricted category, plain host — denied.
    expect(
      await canReviewApplication({ id: "host1", roles: [] }, request.id),
    ).toBe(false);
  });

  it("allows an event host to review a request on an allowed-default category", async () => {
    const category = await insertCategory("allowed");
    const series = await insertSeries(category.id);
    const event = await insertEvent(series.id);
    const request = await insertRequest(event.id, category.id);
    await insertUser("host1");
    await db.insert(eventHosts).values({ eventId: event.id, userId: "host1" });

    expect(
      await canReviewApplication({ id: "host1", roles: [] }, request.id),
    ).toBe(true);
  });

  it("returns false for a nonexistent request", async () => {
    expect(await canReviewApplication({ id: "host1", roles: [] }, 999999)).toBe(
      false,
    );
  });
});

// #186 — the notification audience for application activity must match who
// canReviewEvent actually authorizes, not just "whoever hosts the event".
describe("getEventReviewers", () => {
  it("returns an empty list for an allowed category with no hosts or grants", async () => {
    const category = await insertCategory("allowed");
    const series = await insertSeries(category.id);
    const event = await insertEvent(series.id);

    expect(await getEventReviewers(event.id)).toEqual([]);
  });

  it("includes an event host when the category allows host review", async () => {
    const category = await insertCategory("allowed");
    const series = await insertSeries(category.id);
    const event = await insertEvent(series.id);
    await insertUser("host1");
    await db.insert(eventHosts).values({ eventId: event.id, userId: "host1" });

    const reviewers = await getEventReviewers(event.id);
    expect(reviewers.map((r) => r.userId)).toEqual(["host1"]);
  });

  it("includes a series host when the category allows host review", async () => {
    const category = await insertCategory("allowed");
    const series = await insertSeries(category.id);
    const event = await insertEvent(series.id);
    await insertUser("seriesHost1");
    await db
      .insert(eventSeriesHosts)
      .values({ seriesId: series.id, userId: "seriesHost1" });

    const reviewers = await getEventReviewers(event.id);
    expect(reviewers.map((r) => r.userId)).toEqual(["seriesHost1"]);
  });

  it("excludes a plain host when the category restricts host review", async () => {
    const category = await insertCategory("restricted");
    const series = await insertSeries(category.id);
    const event = await insertEvent(series.id);
    await insertUser("host1");
    await db.insert(eventHosts).values({ eventId: event.id, userId: "host1" });

    expect(await getEventReviewers(event.id)).toEqual([]);
  });

  it("includes an event-scoped grant holder even for a restricted category and even when not a host", async () => {
    const category = await insertCategory("restricted");
    const series = await insertSeries(category.id);
    const event = await insertEvent(series.id);
    await insertUser("reviewer1");
    await db.insert(capabilityGrants).values({
      userId: "reviewer1",
      capability: "review_applications",
      scopeType: "event",
      scopeId: event.id,
    });

    const reviewers = await getEventReviewers(event.id);
    expect(reviewers.map((r) => r.userId)).toEqual(["reviewer1"]);
  });

  it("includes series/category/global-scoped grant holders", async () => {
    const category = await insertCategory("restricted");
    const series = await insertSeries(category.id);
    const event = await insertEvent(series.id);
    await insertUser("seriesReviewer");
    await insertUser("categoryReviewer");
    await insertUser("globalReviewer");
    await db.insert(capabilityGrants).values([
      {
        userId: "seriesReviewer",
        capability: "review_applications",
        scopeType: "series",
        scopeId: series.id,
      },
      {
        userId: "categoryReviewer",
        capability: "review_applications",
        scopeType: "category",
        scopeId: category.id,
      },
      {
        userId: "globalReviewer",
        capability: "review_applications",
        scopeType: "global",
        scopeId: null,
      },
    ]);

    const reviewers = await getEventReviewers(event.id);
    expect(new Set(reviewers.map((r) => r.userId))).toEqual(
      new Set(["seriesReviewer", "categoryReviewer", "globalReviewer"]),
    );
  });

  it("does not include a grant scoped to a different event/series/category", async () => {
    const category = await insertCategory("restricted");
    const series = await insertSeries(category.id);
    const event = await insertEvent(series.id);
    const otherCategory = await insertCategory("allowed");
    const otherSeries = await insertSeries(otherCategory.id);
    const otherEvent = await insertEvent(otherSeries.id);
    await insertUser("reviewer1");
    await db.insert(capabilityGrants).values([
      {
        userId: "reviewer1",
        capability: "review_applications",
        scopeType: "event",
        scopeId: otherEvent.id,
      },
      {
        userId: "reviewer1",
        capability: "review_applications",
        scopeType: "series",
        scopeId: otherSeries.id,
      },
      {
        userId: "reviewer1",
        capability: "review_applications",
        scopeType: "category",
        scopeId: otherCategory.id,
      },
    ]);

    expect(await getEventReviewers(event.id)).toEqual([]);
  });

  it("does not duplicate a user who is both a host and an explicit grant holder", async () => {
    const category = await insertCategory("allowed");
    const series = await insertSeries(category.id);
    const event = await insertEvent(series.id);
    await insertUser("host1");
    await db.insert(eventHosts).values({ eventId: event.id, userId: "host1" });
    await db.insert(capabilityGrants).values({
      userId: "host1",
      capability: "review_applications",
      scopeType: "event",
      scopeId: event.id,
    });

    const reviewers = await getEventReviewers(event.id);
    expect(reviewers.map((r) => r.userId)).toEqual(["host1"]);
  });
});

describe("getNotifiableEventReviewers", () => {
  it("excludes a reviewer who opted out of the given notification type", async () => {
    const category = await insertCategory("allowed");
    const series = await insertSeries(category.id);
    const event = await insertEvent(series.id);
    await insertUser("host1");
    await db.insert(eventHosts).values({ eventId: event.id, userId: "host1" });
    await setEnabledNotificationTypes("host1", []);

    expect(
      await getNotifiableEventReviewers(event.id, "hostApplicationDecided"),
    ).toEqual([]);
  });

  it("includes a reviewer who hasn't opted out", async () => {
    const category = await insertCategory("allowed");
    const series = await insertSeries(category.id);
    const event = await insertEvent(series.id);
    await insertUser("host1");
    await db.insert(eventHosts).values({ eventId: event.id, userId: "host1" });

    const reviewers = await getNotifiableEventReviewers(
      event.id,
      "hostApplicationDecided",
    );
    expect(reviewers.map((r) => r.userId)).toEqual(["host1"]);
  });
});

// #269 — canManageEvent/canManageSeries generalize plain host membership
// with a manage_events capabilityGrant, the same way canReviewEvent already
// generalizes host membership with a review_applications grant.
describe("canManageEvent", () => {
  it("denies a logged-out viewer", async () => {
    const category = await insertCategory("allowed");
    const series = await insertSeries(category.id);
    const event = await insertEvent(series.id);
    expect(await canManageEvent(null, event.id)).toBe(false);
  });

  it("allows a site admin regardless of host status", async () => {
    const category = await insertCategory("allowed");
    const series = await insertSeries(category.id);
    const event = await insertEvent(series.id);
    expect(
      await canManageEvent({ id: "admin1", roles: ["superadmin"] }, event.id),
    ).toBe(true);
  });

  it("allows an event host with no admin roles", async () => {
    const category = await insertCategory("allowed");
    const series = await insertSeries(category.id);
    const event = await insertEvent(series.id);
    await insertUser("host1");
    await db.insert(eventHosts).values({ eventId: event.id, userId: "host1" });

    expect(await canManageEvent({ id: "host1", roles: [] }, event.id)).toBe(
      true,
    );
  });

  it("allows a series host with no per-event host row", async () => {
    const category = await insertCategory("allowed");
    const series = await insertSeries(category.id);
    const event = await insertEvent(series.id);
    await insertUser("host1");
    await db
      .insert(eventSeriesHosts)
      .values({ seriesId: series.id, userId: "host1" });

    expect(await canManageEvent({ id: "host1", roles: [] }, event.id)).toBe(
      true,
    );
  });

  it("denies a regular user who is neither host, admin, nor grant holder", async () => {
    const category = await insertCategory("allowed");
    const series = await insertSeries(category.id);
    const event = await insertEvent(series.id);
    await insertUser("rando");

    expect(await canManageEvent({ id: "rando", roles: [] }, event.id)).toBe(
      false,
    );
  });

  it("allows a manage_events grant scoped to this exact event", async () => {
    const category = await insertCategory("allowed");
    const series = await insertSeries(category.id);
    const event = await insertEvent(series.id);
    await insertUser("manager1");
    await db.insert(capabilityGrants).values({
      userId: "manager1",
      capability: "manage_events",
      scopeType: "event",
      scopeId: event.id,
    });

    expect(await canManageEvent({ id: "manager1", roles: [] }, event.id)).toBe(
      true,
    );
  });

  it("allows a manage_events grant scoped to this event's series", async () => {
    const category = await insertCategory("allowed");
    const series = await insertSeries(category.id);
    const event = await insertEvent(series.id);
    await insertUser("manager1");
    await db.insert(capabilityGrants).values({
      userId: "manager1",
      capability: "manage_events",
      scopeType: "series",
      scopeId: series.id,
    });

    expect(await canManageEvent({ id: "manager1", roles: [] }, event.id)).toBe(
      true,
    );
  });

  it("allows a manage_events grant scoped to this event's category", async () => {
    const category = await insertCategory("allowed");
    const series = await insertSeries(category.id);
    const event = await insertEvent(series.id);
    await insertUser("manager1");
    await db.insert(capabilityGrants).values({
      userId: "manager1",
      capability: "manage_events",
      scopeType: "category",
      scopeId: category.id,
    });

    expect(await canManageEvent({ id: "manager1", roles: [] }, event.id)).toBe(
      true,
    );
  });

  it("allows a global manage_events grant", async () => {
    const category = await insertCategory("allowed");
    const series = await insertSeries(category.id);
    const event = await insertEvent(series.id);
    await insertUser("manager1");
    await db.insert(capabilityGrants).values({
      userId: "manager1",
      capability: "manage_events",
      scopeType: "global",
      scopeId: null,
    });

    expect(await canManageEvent({ id: "manager1", roles: [] }, event.id)).toBe(
      true,
    );
  });

  it("does not honor a manage_events grant scoped to a different event/series/category", async () => {
    const category = await insertCategory("allowed");
    const series = await insertSeries(category.id);
    const event = await insertEvent(series.id);
    const otherCategory = await insertCategory("restricted");
    const otherSeries = await insertSeries(otherCategory.id);
    const otherEvent = await insertEvent(otherSeries.id);
    await insertUser("manager1");
    await db.insert(capabilityGrants).values([
      {
        userId: "manager1",
        capability: "manage_events",
        scopeType: "event",
        scopeId: otherEvent.id,
      },
      {
        userId: "manager1",
        capability: "manage_events",
        scopeType: "series",
        scopeId: otherSeries.id,
      },
      {
        userId: "manager1",
        capability: "manage_events",
        scopeType: "category",
        scopeId: otherCategory.id,
      },
    ]);

    expect(await canManageEvent({ id: "manager1", roles: [] }, event.id)).toBe(
      false,
    );
  });

  it("does not honor a review_applications grant (distinct capability)", async () => {
    const category = await insertCategory("allowed");
    const series = await insertSeries(category.id);
    const event = await insertEvent(series.id);
    await insertUser("reviewer1");
    await db.insert(capabilityGrants).values({
      userId: "reviewer1",
      capability: "review_applications",
      scopeType: "event",
      scopeId: event.id,
    });

    expect(await canManageEvent({ id: "reviewer1", roles: [] }, event.id)).toBe(
      false,
    );
  });
});

describe("canManageSeries", () => {
  it("denies a logged-out viewer", async () => {
    const category = await insertCategory("allowed");
    const series = await insertSeries(category.id);
    expect(await canManageSeries(null, series.id)).toBe(false);
  });

  it("allows a site admin regardless of host status", async () => {
    const category = await insertCategory("allowed");
    const series = await insertSeries(category.id);
    expect(
      await canManageSeries({ id: "admin1", roles: ["superadmin"] }, series.id),
    ).toBe(true);
  });

  it("allows a series host with no admin roles", async () => {
    const category = await insertCategory("allowed");
    const series = await insertSeries(category.id);
    await insertUser("host1");
    await db
      .insert(eventSeriesHosts)
      .values({ seriesId: series.id, userId: "host1" });

    expect(await canManageSeries({ id: "host1", roles: [] }, series.id)).toBe(
      true,
    );
  });

  it("denies a regular user who is neither host, admin, nor grant holder", async () => {
    const category = await insertCategory("allowed");
    const series = await insertSeries(category.id);
    await insertUser("rando");

    expect(await canManageSeries({ id: "rando", roles: [] }, series.id)).toBe(
      false,
    );
  });

  it("allows a manage_events grant scoped to this exact series", async () => {
    const category = await insertCategory("allowed");
    const series = await insertSeries(category.id);
    await insertUser("manager1");
    await db.insert(capabilityGrants).values({
      userId: "manager1",
      capability: "manage_events",
      scopeType: "series",
      scopeId: series.id,
    });

    expect(
      await canManageSeries({ id: "manager1", roles: [] }, series.id),
    ).toBe(true);
  });

  it("allows a manage_events grant scoped to this series' category", async () => {
    const category = await insertCategory("allowed");
    const series = await insertSeries(category.id);
    await insertUser("manager1");
    await db.insert(capabilityGrants).values({
      userId: "manager1",
      capability: "manage_events",
      scopeType: "category",
      scopeId: category.id,
    });

    expect(
      await canManageSeries({ id: "manager1", roles: [] }, series.id),
    ).toBe(true);
  });

  it("allows a global manage_events grant", async () => {
    const category = await insertCategory("allowed");
    const series = await insertSeries(category.id);
    await insertUser("manager1");
    await db.insert(capabilityGrants).values({
      userId: "manager1",
      capability: "manage_events",
      scopeType: "global",
      scopeId: null,
    });

    expect(
      await canManageSeries({ id: "manager1", roles: [] }, series.id),
    ).toBe(true);
  });

  it("does not honor a manage_events grant scoped to a different series/category", async () => {
    const category = await insertCategory("allowed");
    const series = await insertSeries(category.id);
    const otherCategory = await insertCategory("restricted");
    const otherSeries = await insertSeries(otherCategory.id);
    await insertUser("manager1");
    await db.insert(capabilityGrants).values([
      {
        userId: "manager1",
        capability: "manage_events",
        scopeType: "series",
        scopeId: otherSeries.id,
      },
      {
        userId: "manager1",
        capability: "manage_events",
        scopeType: "category",
        scopeId: otherCategory.id,
      },
    ]);

    expect(
      await canManageSeries({ id: "manager1", roles: [] }, series.id),
    ).toBe(false);
  });
});

// A request whose signed-in user is the stored row `id`, with no roles.
async function makeContext(id: string) {
  await insertUser(id);
  const row = await db.query.user.findFirst({ where: eq(user.id, id) });
  const context = new RouterContextProvider();
  context.set(userContext, { ...row!, roles: [] });
  return context;
}

describe("abilities for one event or series", () => {
  it("answers canOne for a host's own event but not canAll, nor another event", async () => {
    const category = await insertCategory("allowed");
    const series = await insertSeries(category.id);
    const event = await insertEvent(series.id);
    const other = await insertEvent((await insertSeries(category.id)).id);
    await insertUser("host1");
    await db.insert(eventHosts).values({ eventId: event.id, userId: "host1" });

    const ability = await buildEventAbility(
      { id: "host1", roles: [] },
      event.id,
    );
    expect(ability.canOne("manage", "Event", { id: event.id })).toBe(true);
    expect(ability.canOne("manage", "Event", { id: other.id })).toBe(false);
    expect(ability.canAll("manage", "Event")).toBe(false);
    expect(ability.canAll("manage", "EventSeries")).toBe(false);
  });

  it("gives a site-wide manage_events grant every event and the series admin", async () => {
    const category = await insertCategory("allowed");
    const series = await insertSeries(category.id);
    const event = await insertEvent(series.id);
    await insertUser("grantee");
    await db.insert(capabilityGrants).values({
      userId: "grantee",
      capability: "manage_events",
      scopeType: "global",
      scopeId: null,
    });

    const ability = await buildEventAbility(
      { id: "grantee", roles: [] },
      event.id,
    );
    expect(ability.canAll("manage", "EventSeries")).toBe(true);
    expect(ability.canOne("manage", "Event", { id: event.id })).toBe(true);
    expect(ability.canAll("manage", "User")).toBe(false);
  });

  it("builds once per request and event, and separately for another event", async () => {
    const category = await insertCategory("allowed");
    const series = await insertSeries(category.id);
    const event = await insertEvent(series.id);
    const other = await insertEvent((await insertSeries(category.id)).id);
    const context = await makeContext("u1");

    const first = getEventAbility(context, event.id);
    expect(getEventAbility(context, event.id)).toBe(first);
    expect(getEventAbility(context, other.id)).not.toBe(first);
    expect(getSeriesAbility(context, series.id)).toBe(
      getSeriesAbility(context, series.id),
    );
    await first;
  });

  it("does not share abilities between requests", async () => {
    const category = await insertCategory("allowed");
    const series = await insertSeries(category.id);
    const event = await insertEvent(series.id);
    await insertUser("host1");
    await db.insert(eventHosts).values({ eventId: event.id, userId: "host1" });

    const host = await getEventAbility(await makeContext("host1"), event.id);
    const stranger = await getEventAbility(await makeContext("u2"), event.id);
    expect(host.canOne("manage", "Event", { id: event.id })).toBe(true);
    expect(stranger.canOne("manage", "Event", { id: event.id })).toBe(false);
  });
});

describe("assertCanReviewRequest", () => {
  it("returns for someone who may review the request's event", async () => {
    const category = await insertCategory("allowed");
    const series = await insertSeries(category.id);
    const event = await insertEvent(series.id);
    const request = await insertRequest(event.id, category.id);

    await expect(
      assertCanReviewRequest(
        { id: "admin1", roles: ["superadmin"] },
        request.id,
      ),
    ).resolves.toBeUndefined();
  });

  it("throws a 403 for anyone else, and for a request that does not exist", async () => {
    const category = await insertCategory("allowed");
    const series = await insertSeries(category.id);
    const event = await insertEvent(series.id);
    const request = await insertRequest(event.id, category.id);

    await expect(
      assertCanReviewRequest({ id: "u2", roles: [] }, request.id),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      assertCanReviewRequest({ id: "admin1", roles: ["superadmin"] }, 999999),
    ).rejects.toMatchObject({ status: 403 });
  });
});

describe("read OnlineDetails", () => {
  async function eventWithRegistration(
    status?: "confirmed" | "waitlisted" | "cancelled",
  ) {
    const category = await insertCategory("allowed");
    const series = await insertSeries(category.id);
    const event = await insertEvent(series.id);
    await insertUser("u1");
    if (status) {
      const [tier] = await db
        .insert(registrationTiers)
        .values({ categoryId: category.id, name: "Attendee", slug: "attendee" })
        .returning({ id: registrationTiers.id });
      await db.insert(registrations).values({
        eventId: event.id,
        tierId: tier.id,
        userId: "u1",
        status,
      });
    }
    return event.id;
  }

  async function canRead(viewer: Viewer, eventId: number) {
    const ability = await buildEventAbility(viewer, eventId);
    return ability.canOne("read", "OnlineDetails", { eventId });
  }

  it("allows a confirmed attendee", async () => {
    const eventId = await eventWithRegistration("confirmed");
    expect(await canRead({ id: "u1", roles: [] }, eventId)).toBe(true);
  });

  it.each(["waitlisted", "cancelled"] as const)(
    "denies a %s registration",
    async (status) => {
      const eventId = await eventWithRegistration(status);
      expect(await canRead({ id: "u1", roles: [] }, eventId)).toBe(false);
    },
  );

  it("denies a logged-out visitor and someone with no registration", async () => {
    const eventId = await eventWithRegistration();
    expect(await canRead(null, eventId)).toBe(false);
    expect(await canRead({ id: "u1", roles: [] }, eventId)).toBe(false);
  });

  it("allows a host, a site admin and a site-wide manager without a registration", async () => {
    const eventId = await eventWithRegistration();
    await db.insert(eventHosts).values({ eventId, userId: "u1" });
    await insertUser("admin1");
    await insertUser("manager1");
    await db.insert(capabilityGrants).values({
      userId: "manager1",
      capability: "manage_events",
      scopeType: "global",
      scopeId: null,
    });

    expect(await canRead({ id: "u1", roles: [] }, eventId)).toBe(true);
    expect(
      await canRead({ id: "admin1", roles: ["superadmin"] }, eventId),
    ).toBe(true);
    expect(await canRead({ id: "manager1", roles: [] }, eventId)).toBe(true);
  });

  it("is only for the event it was granted on", async () => {
    const eventId = await eventWithRegistration("confirmed");
    const loaded = await loadEvent(eventId);
    const otherId = await insertEvent(
      (await insertSeries(loaded!.effective.categoryId!)).id,
    );
    const ability = await buildEventAbility({ id: "u1", roles: [] }, eventId);

    expect(ability.canOne("read", "OnlineDetails", { eventId })).toBe(true);
    expect(ability.canOne("read", "OnlineDetails", { eventId: otherId })).toBe(
      false,
    );
    expect(ability.canAll("read", "OnlineDetails")).toBe(false);
  });
});

describe("cancelling registrations for one event", () => {
  it("lets a host cancel any registration for their event, and not another event's", async () => {
    const category = await insertCategory("allowed");
    const event = await insertEvent((await insertSeries(category.id)).id);
    const other = await insertEvent((await insertSeries(category.id)).id);
    await insertUser("host1");
    await db.insert(eventHosts).values({ eventId: event.id, userId: "host1" });

    const ability = await buildEventAbility(
      { id: "host1", roles: [] },
      event.id,
    );

    expect(
      ability.canOne("delete", "Registration", {
        eventId: event.id,
        userId: "member",
      }),
    ).toBe(true);
    expect(
      ability.canOne("delete", "Registration", {
        eventId: other.id,
        userId: "member",
      }),
    ).toBe(false);
    expect(ability.canAll("delete", "Registration")).toBe(false);
  });

  it("does not let someone who doesn't manage the event cancel its registrations", async () => {
    const category = await insertCategory("allowed");
    const event = await insertEvent((await insertSeries(category.id)).id);
    await insertUser("u1");

    const ability = await buildEventAbility({ id: "u1", roles: [] }, event.id);

    expect(
      ability.canOne("delete", "Registration", {
        eventId: event.id,
        userId: "member",
      }),
    ).toBe(false);
  });
});
