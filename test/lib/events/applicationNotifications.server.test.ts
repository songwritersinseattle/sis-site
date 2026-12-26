import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { sentMail, sentSubjects, textOf } from "~/test/mail";
import { eq } from "drizzle-orm";
import {
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  stubDbTransactions,
  db,
  insertTestUser,
} from "~/test/db";
import {
  capabilityGrants,
  eventCategories,
  eventHosts,
  eventSeries,
  eventTierFields,
  events,
  registrationRequests,
  registrationTiers,
  registrations,
  user,
} from "~/lib/db/schema";
import { setEnabledNotificationTypes } from "~/lib/notifications.server";
import {
  acceptPerformerRequestAndNotify,
  rejectPerformerRequestAndNotify,
  withdrawConfirmedRegistrationAndNotify,
} from "~/lib/events/applicationNotifications.server";
import { eventTimes } from "~/test/events";
import { defineAbilitiesFor } from "~/lib/abilities";

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

async function insertFixtures() {
  const [category] = await db
    .insert(eventCategories)
    .values({ name: "Showcase", slug: "showcase" })
    .returning({ id: eventCategories.id });
  const [tier] = await db
    .insert(registrationTiers)
    .values({
      categoryId: category.id,
      name: "Performer",
      slug: "performer",
      sortOrder: 0,
      requiresApproval: true,
    })
    .returning();
  const [series] = await db
    .insert(eventSeries)
    .values({
      name: "Test Series",
      categoryId: category.id,
      startTime: "19:00:00",
      endTime: "21:00:00",
    })
    .returning({ id: eventSeries.id });
  const [event] = await db
    .insert(events)
    .values({
      seriesId: series.id,
      originalDate: "2026-06-13",
      ...eventTimes({
        date: "2026-06-13",
        startTime: "19:00:00",
        endTime: "21:00:00",
      }),
    })
    .returning({ id: events.id });
  await db.insert(eventTierFields).values([
    {
      eventId: event.id,
      tierId: tier.id,
      slug: "artistName",
      sortOrder: 0,
      label: "Artist Name",
      role: "name",
    },
    {
      eventId: event.id,
      tierId: tier.id,
      slug: "email",
      sortOrder: 1,
      label: "Email",
      role: "email",
    },
  ]);

  await db
    .insert(user)
    .values({
      id: "host1",
      name: "Host One",
      email: "host1@example.com",
      emailVerified: false,
    })
    .onConflictDoNothing();
  await db.insert(eventHosts).values({ eventId: event.id, userId: "host1" });

  const [request] = await db
    .insert(registrationRequests)
    .values({
      eventId: event.id,
      tierId: tier.id,
      userId: await insertTestUser(),
      status: "pending",
      additionalInfo: {
        answers: { artistName: "The Band", email: "band@example.com" },
      },
    })
    .returning();

  return { tier, event, requestId: request.id };
}

describe("acceptPerformerRequestAndNotify", () => {
  it("accepts the request and notifies the event's hosts", async () => {
    const { tier, requestId } = await insertFixtures();

    const result = await acceptPerformerRequestAndNotify(requestId);
    expect(result).toEqual({ ok: true });

    const [updated] = await db
      .select()
      .from(registrationRequests)
      .where(eq(registrationRequests.id, requestId));
    expect(updated.status).toBe("accepted");

    expect(sentSubjects()).toEqual([
      expect.stringMatching(/^host1@example\.com: Application approved: /),
    ]);
    expect(textOf(sentMail[0])).toContain(
      `The Band (band@example.com)'s application for "${tier.name}"`,
    );
  });

  it("doesn't notify hosts when the request doesn't exist", async () => {
    await insertFixtures();

    await expect(acceptPerformerRequestAndNotify(999999)).rejects.toMatchObject(
      { status: 404 },
    );

    expect(sentMail).toEqual([]);
  });
});

describe("rejectPerformerRequestAndNotify", () => {
  it("rejects the request and notifies the event's hosts", async () => {
    const { tier, requestId } = await insertFixtures();

    const result = await rejectPerformerRequestAndNotify(requestId);
    expect(result).toEqual({ ok: true });

    const [updated] = await db
      .select()
      .from(registrationRequests)
      .where(eq(registrationRequests.id, requestId));
    expect(updated.status).toBe("rejected");

    expect(sentSubjects()).toEqual([
      expect.stringMatching(/^host1@example\.com: Application rejected: /),
    ]);
    expect(textOf(sentMail[0])).toContain(
      `The Band (band@example.com)'s application for "${tier.name}"`,
    );
  });

  it("doesn't notify a host who has opted out of application-decided notifications", async () => {
    const { requestId } = await insertFixtures();
    await setEnabledNotificationTypes("host1", []);

    await rejectPerformerRequestAndNotify(requestId);

    expect(sentMail).toEqual([]);
  });
});

// #186 — the decision-notification audience must follow the same
// review-permission rules as the actual approve/reject gate (#181), not
// just "whoever hosts the event".
describe("notification audience respects review permissions (#186)", () => {
  async function insertRestrictedFixtures() {
    const [category] = await db
      .insert(eventCategories)
      .values({
        name: "Showcase",
        slug: "showcase-restricted",
        hostReviewDefault: "restricted",
      })
      .returning({ id: eventCategories.id });
    const [tier] = await db
      .insert(registrationTiers)
      .values({
        categoryId: category.id,
        name: "Performer",
        slug: "performer",
        sortOrder: 0,
        requiresApproval: true,
      })
      .returning();
    const [series] = await db
      .insert(eventSeries)
      .values({
        name: "Test Series",
        categoryId: category.id,
        startTime: "19:00:00",
        endTime: "21:00:00",
      })
      .returning({ id: eventSeries.id });
    const [event] = await db
      .insert(events)
      .values({
        seriesId: series.id,
        originalDate: "2026-06-13",
        ...eventTimes({
          date: "2026-06-13",
          startTime: "19:00:00",
          endTime: "21:00:00",
        }),
      })
      .returning({ id: events.id });

    const [request] = await db
      .insert(registrationRequests)
      .values({
        eventId: event.id,
        tierId: tier.id,
        userId: await insertTestUser(),
        status: "pending",
        additionalInfo: { answers: {} },
      })
      .returning();

    return { event, requestId: request.id };
  }

  it("doesn't notify a plain host of a review-restricted category", async () => {
    const { event, requestId } = await insertRestrictedFixtures();
    await db
      .insert(user)
      .values({ id: "host1", name: "Host One", email: "host1@example.com" })
      .onConflictDoNothing();
    await db.insert(eventHosts).values({ eventId: event.id, userId: "host1" });

    await rejectPerformerRequestAndNotify(requestId);

    expect(sentMail).toEqual([]);
  });

  it("notifies a non-host who holds an explicit review_applications grant", async () => {
    const { event, requestId } = await insertRestrictedFixtures();
    await db
      .insert(user)
      .values({
        id: "reviewer1",
        name: "Reviewer One",
        email: "reviewer1@example.com",
      })
      .onConflictDoNothing();
    await db.insert(capabilityGrants).values({
      userId: "reviewer1",
      capability: "review_applications",
      scopeType: "event",
      scopeId: event.id,
    });

    await rejectPerformerRequestAndNotify(requestId);

    expect(sentSubjects()).toEqual([
      expect.stringMatching(/^reviewer1@example\.com: Application rejected: /),
    ]);
  });
});

describe("withdrawConfirmedRegistrationAndNotify", () => {
  async function insertConfirmedFixtures() {
    const { tier, event, requestId } = await insertFixtures();
    await db
      .insert(user)
      .values({
        id: "performer1",
        name: "Performer One",
        email: "performer1@example.com",
        emailVerified: false,
      })
      .onConflictDoNothing();
    await db
      .update(registrationRequests)
      .set({ userId: "performer1", status: "accepted" })
      .where(eq(registrationRequests.id, requestId));
    const [registration] = await db
      .insert(registrations)
      .values({
        eventId: event.id,
        tierId: tier.id,
        userId: "performer1",
        requestId,
        status: "confirmed",
      })
      .returning();

    return { tier, event, requestId, registrationId: registration.id };
  }

  const performer = {
    id: "performer1",
    name: "Performer One",
    email: "performer1@example.com",
  };

  it("cancels the registration, withdraws the request, and notifies the performer and hosts", async () => {
    const { tier, requestId, registrationId } = await insertConfirmedFixtures();

    const result = await withdrawConfirmedRegistrationAndNotify(
      registrationId,
      performer,
      defineAbilitiesFor(performer),
    );
    expect(result).toEqual({ ok: true });

    const updatedRegistration = await db.query.registrations.findFirst({
      where: eq(registrations.id, registrationId),
    });
    expect(updatedRegistration?.status).toBe("cancelled");

    const updatedRequest = await db.query.registrationRequests.findFirst({
      where: eq(registrationRequests.id, requestId),
    });
    expect(updatedRequest?.status).toBe("withdrawn");

    expect(sentSubjects().sort()).toEqual([
      expect.stringMatching(/^host1@example\.com: Application withdrawn: /),
      expect.stringMatching(
        /^performer1@example\.com: Application withdrawn: /,
      ),
    ]);
    const bodyTo = (address: string) =>
      textOf(sentMail.find((mail) => mail.to === address)!);
    expect(bodyTo(performer.email)).toContain(`"${tier.name}" application`);
    expect(bodyTo("host1@example.com")).toContain(
      `The Band (band@example.com) withdrew their accepted "${tier.name}"`,
    );
  });

  it("refuses to withdraw another user's registration", async () => {
    const { registrationId } = await insertConfirmedFixtures();

    const stranger = {
      id: "someone-else",
      name: "Someone Else",
      email: "someone@example.com",
    };
    const result = await withdrawConfirmedRegistrationAndNotify(
      registrationId,
      stranger,
      defineAbilitiesFor(stranger),
    );
    expect(result).toEqual({ error: "Not authorized" });

    expect(sentMail).toEqual([]);
  });

  it("doesn't notify a host who has opted out of application-withdrawn notifications", async () => {
    const { registrationId } = await insertConfirmedFixtures();
    await setEnabledNotificationTypes("host1", []);

    await withdrawConfirmedRegistrationAndNotify(
      registrationId,
      performer,
      defineAbilitiesFor(performer),
    );

    expect(sentSubjects()).toEqual([
      expect.stringMatching(
        /^performer1@example\.com: Application withdrawn: /,
      ),
    ]);
  });
});
