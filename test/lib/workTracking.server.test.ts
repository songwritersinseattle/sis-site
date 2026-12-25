import { beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import {
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  stubDbTransactions,
  db,
} from "~/test/db";
import {
  eventCategories,
  eventTierSettings,
  events,
  payments,
  registrationTiers,
  registrations,
  user,
} from "~/lib/db/schema";
import { eventTimes } from "~/test/events";
import { waitlistTracker } from "~/lib/events/waitlistReconciliation.server";
import { holdExpiryTracker } from "~/handlers/expire-checkout-holds";
import { announcementTracker } from "~/lib/events/eventPublishing.server";
import { describeWorkTrackerContract } from "@ballast-js/jobs/testing";

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

const NOW = new Date("2026-06-13T12:00:00Z");

// ── a tier's waitlist, progress in the registration's status ────────────────

async function seedTier(options: { capacity: number; price: number }) {
  const [category] = await db
    .insert(eventCategories)
    .values({ name: "Open Mic", slug: "open-mic" })
    .returning({ id: eventCategories.id });
  const [tier] = await db
    .insert(registrationTiers)
    .values({
      categoryId: category.id,
      name: "Attendee",
      slug: "attendee",
      sortOrder: 1,
    })
    .returning({ id: registrationTiers.id });
  const [event] = await db
    .insert(events)
    .values({
      categoryId: category.id,
      originalDate: "2026-06-20",
      ...eventTimes({
        date: "2026-06-20",
        startTime: "19:00:00",
        endTime: "21:00:00",
      }),
      title: "Test Event",
    })
    .returning({ id: events.id });
  await db.insert(eventTierSettings).values({
    eventId: event.id,
    tierId: tier.id,
    capacity: options.capacity,
    price: options.price,
  });
  return { eventId: event.id, tierId: tier.id };
}

async function seedRegistrations(
  eventId: number,
  tierId: number,
  count: number,
  status: "waitlisted" | "awaiting_payment",
  expiresAt?: Date,
) {
  for (let i = 1; i <= count; i++) {
    await db.insert(user).values({
      id: `u${i}`,
      name: `u${i}`,
      email: `u${i}@example.com`,
      stripeCustomerId: `cus_u${i}`,
    });
    await db.insert(registrations).values({
      eventId,
      tierId,
      userId: `u${i}`,
      status,
      expiresAt,
      stripePaymentMethodId: `pm_u${i}`,
    });
  }
}

let waitlist: { eventId: number; tierId: number };
describeWorkTrackerContract("waitlistTracker", {
  exclusive: false,
  now: NOW,
  seed: async (count) => {
    waitlist = await seedTier({ capacity: 10, price: 1000 });
    await seedRegistrations(
      waitlist.eventId,
      waitlist.tierId,
      count,
      "waitlisted",
    );
  },
  tracker: () => waitlistTracker(waitlist.eventId, waitlist.tierId, 1000, db),
  idOf: (claim) => String(claim.registration.id),
  // What a charge records: a payment, which is how a hold counts as finished.
  finish: async (claim) => {
    const existing = await db.query.payments.findFirst({
      where: eq(payments.registrationId, claim.registration.id),
    });
    if (existing) return;
    await db.insert(payments).values({
      registrationId: claim.registration.id,
      stripePaymentIntentId: `pi_${claim.registration.id}`,
      amount: 1000,
      currency: "usd",
      status: "succeeded",
    });
    await db
      .update(registrations)
      .set({ status: "confirmed" })
      .where(eq(registrations.id, claim.registration.id));
  },
});

// ── abandoned checkout holds, the marker after the effect ───────────────────

let holds: { eventId: number; tierId: number };
describeWorkTrackerContract("holdExpiryTracker", {
  exclusive: false,
  now: NOW,
  seed: async (count) => {
    holds = await seedTier({ capacity: 10, price: 1000 });
    await seedRegistrations(
      holds.eventId,
      holds.tierId,
      count,
      "awaiting_payment",
      new Date(NOW.getTime() - 60_000),
    );
  },
  tracker: () => holdExpiryTracker(db),
  idOf: (registration) => String(registration.id),
  finish: async () => {},
});

// ── announcing events, the stamp on the event is the claim ──────────────────

let announceCandidates: { id: number }[] = [];
describeWorkTrackerContract("announcementTracker", {
  exclusive: true,
  now: NOW,
  seed: async (count) => {
    announceCandidates = [];
    for (let i = 0; i < count; i++) {
      const [category] = await db
        .insert(eventCategories)
        .values({ name: "Open Mic", slug: `open-mic-${i}` })
        .returning({ id: eventCategories.id });
      const [event] = await db
        .insert(events)
        .values({
          categoryId: category.id,
          originalDate: "2026-06-20",
          ...eventTimes({
            date: "2026-06-20",
            startTime: "19:00:00",
            endTime: "21:00:00",
          }),
          title: `Event ${i}`,
          isPublic: true,
        })
        .returning({ id: events.id });
      announceCandidates.push({ id: event.id });
    }
  },
  tracker: () => announcementTracker(announceCandidates, db),
  idOf: (event) => String(event.id),
  finish: async () => {},
});
