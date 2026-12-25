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
  events,
  registrations,
  registrationTiers,
  user,
} from "~/lib/db/schema";
import * as repo from "~/lib/repositories/payments.server";
import { eventTimes } from "~/test/events";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

/** One registration of ann's on a "Gala" event. */
async function seed() {
  const [category] = await db
    .insert(eventCategories)
    .values({ name: "Showcase", slug: "showcase" })
    .returning();
  const [event] = await db
    .insert(events)
    .values({
      title: "Gala",
      categoryId: category.id,
      originalDate: "2099-06-13",
      ...eventTimes({
        date: "2099-06-13",
        startTime: "19:00:00",
        endTime: "21:00:00",
      }),
    })
    .returning();
  const [tier] = await db
    .insert(registrationTiers)
    .values({ categoryId: category.id, name: "Attendee", slug: "attendee" })
    .returning();
  await db.insert(user).values({ id: "ann", name: "ann", email: "a@x.com" });
  const [registration] = await db
    .insert(registrations)
    .values({
      eventId: event.id,
      tierId: tier.id,
      userId: "ann",
      status: "confirmed",
    })
    .returning();
  return registration.id;
}

/**
 * A failed payment followed by a successful one. The failed one is inserted
 * first but has the newer `createdAt`, to tell "latest" from "newest" apart.
 */
async function seedTwoPayments() {
  const registrationId = await seed();
  const common = { registrationId, amount: 500, currency: "usd" };
  await repo.insertPayment(db, {
    ...common,
    stripePaymentIntentId: "pi_failed",
    status: "failed",
    createdAt: new Date("2030-01-02T00:00:00Z"),
  });
  await repo.insertPayment(db, {
    ...common,
    stripePaymentIntentId: "pi_ok",
    status: "succeeded",
    createdAt: new Date("2030-01-01T00:00:00Z"),
  });
  return registrationId;
}

describe("finding payments", () => {
  it("tells the last inserted from the newest", async () => {
    const id = await seedTwoPayments();

    const latest = await repo.findLatestPaymentOfRegistration(db, id);
    const newest = await repo.findNewestPaymentOfRegistration(db, id);

    expect(latest?.stripePaymentIntentId).toBe("pi_ok");
    expect(newest?.stripePaymentIntentId).toBe("pi_failed");
  });

  it("finds by registration, success, intent and id with its owner", async () => {
    const id = await seedTwoPayments();

    expect(await repo.findPaymentOfRegistration(db, id)).toBeDefined();
    expect(await repo.findPaymentOfRegistration(db, -1)).toBeUndefined();
    expect(
      (await repo.findSucceededPaymentOfRegistration(db, id))
        ?.stripePaymentIntentId,
    ).toBe("pi_ok");
    const failed = await repo.findPaymentByIntent(db, "pi_failed");
    expect(failed?.status).toBe("failed");
    expect(
      (await repo.findPaymentWithOwner(db, failed!.id))?.registration,
    ).toEqual({ userId: "ann" });
  });

  it("lists only that user's payments, newest first", async () => {
    await seedTwoPayments();

    const rows = await repo.listPaymentsOfUserWithEvents(db, "ann");

    expect(rows.map((r) => r.status)).toEqual(["failed", "succeeded"]);
    expect(rows[0].registration.event.title).toBe("Gala");
    expect(await repo.listPaymentsOfUserWithEvents(db, "bob")).toEqual([]);
  });
});

describe("writing payments", () => {
  it("updates by id or intent, and deletes, one payment", async () => {
    await seedTwoPayments();
    const ok = (await repo.findPaymentByIntent(db, "pi_ok"))!;

    await repo.updatePayment(db, ok.id, { amount: 700 });
    await repo.updatePaymentByIntent(db, "pi_ok", { status: "refunded" });

    expect(await repo.findPaymentByIntent(db, "pi_ok")).toMatchObject({
      amount: 700,
      status: "refunded",
    });
    expect((await repo.findPaymentByIntent(db, "pi_failed"))?.amount).toBe(500);

    await repo.deletePayment(db, ok.id);
    expect(await repo.findPaymentByIntent(db, "pi_ok")).toBeUndefined();
    expect(await repo.findPaymentByIntent(db, "pi_failed")).toBeDefined();
  });
});
