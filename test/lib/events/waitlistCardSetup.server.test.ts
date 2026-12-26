import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { stripeClient } from "~/test/stripe";
import { eq } from "drizzle-orm";
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";
import {
  eventCategories,
  events,
  registrationTiers,
  registrations,
  user,
} from "~/lib/db/schema";
import { startWaitlistCardSetup } from "~/lib/events/waitlistCardSetup.server";
import { eventTimes } from "~/test/events";
import { defineAbilitiesFor } from "~/lib/abilities";

// What a signed-in member with no special roles is handed by the route.
const memberAbility = (id: string) => defineAbilitiesFor({ id, roles: [] });

const createCustomer = stripeClient.customers.create;
beforeEach(() => {
  createCustomer.mockImplementation(async () => ({
    id: "cus_new",
  }));
});
const createSetupIntent = stripeClient.setupIntents.create;
beforeEach(() => {
  createSetupIntent.mockImplementation(async () => ({
    id: "seti_1",
    client_secret: "seti_secret_1",
  }));
});

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
beforeEach(() => {
  createCustomer.mockClear();
  createSetupIntent.mockClear();
});
afterEach(rollbackDb);

async function insertWaitlistedRegistration(opts: {
  userId: string;
  stripeCustomerId?: string | null;
}) {
  await db.insert(user).values({
    id: opts.userId,
    name: opts.userId,
    email: `${opts.userId}@example.com`,
    stripeCustomerId: opts.stripeCustomerId ?? null,
  });
  const [category] = await db
    .insert(eventCategories)
    .values({ name: "Open Mic", slug: `open-mic-${opts.userId}` })
    .returning({ id: eventCategories.id });
  const [tier] = await db
    .insert(registrationTiers)
    .values({ categoryId: category.id, name: "Attendee", slug: "attendee" })
    .returning({ id: registrationTiers.id });
  const [event] = await db
    .insert(events)
    .values({
      categoryId: category.id,
      originalDate: "2999-01-01",
      ...eventTimes({
        date: "2999-01-01",
        startTime: "19:00:00",
        endTime: "21:00:00",
      }),
      title: "Test Event",
    })
    .returning({ id: events.id });
  const [registration] = await db
    .insert(registrations)
    .values({
      eventId: event.id,
      tierId: tier.id,
      userId: opts.userId,
      status: "waitlisted",
    })
    .returning({ id: registrations.id });
  return registration.id;
}

describe("startWaitlistCardSetup", () => {
  it("creates a Stripe customer and a SetupIntent for a first-time user", async () => {
    const registrationId = await insertWaitlistedRegistration({
      userId: "u1",
    });

    const result = await startWaitlistCardSetup(
      registrationId,
      memberAbility("u1"),
    );

    expect(result).toEqual({
      ok: true,
      clientSecret: "seti_secret_1",
      setupIntentId: "seti_1",
    });
    expect(createCustomer).toHaveBeenCalledWith(
      expect.objectContaining({ email: "u1@example.com" }),
    );
    expect(createSetupIntent).toHaveBeenCalledWith(
      expect.objectContaining({
        customer: "cus_new",
        metadata: { registrationId: String(registrationId) },
      }),
    );
    const updatedUser = await db.query.user.findFirst({
      where: eq(user.id, "u1"),
    });
    expect(updatedUser?.stripeCustomerId).toBe("cus_new");
  });

  it("reuses an existing Stripe customer instead of creating a new one", async () => {
    const registrationId = await insertWaitlistedRegistration({
      userId: "u1",
      stripeCustomerId: "cus_existing",
    });

    const result = await startWaitlistCardSetup(
      registrationId,
      memberAbility("u1"),
    );

    expect(result).toEqual({
      ok: true,
      clientSecret: "seti_secret_1",
      setupIntentId: "seti_1",
    });
    expect(createCustomer).not.toHaveBeenCalled();
    expect(createSetupIntent).toHaveBeenCalledWith(
      expect.objectContaining({ customer: "cus_existing" }),
    );
  });

  it("returns an error for another user's registration", async () => {
    const registrationId = await insertWaitlistedRegistration({
      userId: "u1",
    });

    const result = await startWaitlistCardSetup(
      registrationId,
      memberAbility("u2"),
    );

    expect(result).toEqual({ error: "Not authorized" });
  });

  it("returns an error when the registration is no longer waitlisted", async () => {
    const registrationId = await insertWaitlistedRegistration({
      userId: "u1",
    });
    await db
      .update(registrations)
      .set({ status: "confirmed" })
      .where(eq(registrations.id, registrationId));

    const result = await startWaitlistCardSetup(
      registrationId,
      memberAbility("u1"),
    );

    expect(result).toEqual({
      error: "This registration is no longer waitlisted",
    });
  });

  it("returns an error for a nonexistent registration", async () => {
    const result = await startWaitlistCardSetup(999999, memberAbility("u1"));

    expect(result).toEqual({ error: "Registration not found" });
  });
});
