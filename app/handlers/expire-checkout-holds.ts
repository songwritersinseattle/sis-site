import type Stripe from "stripe";
import { defineSweep } from "./defineSweep";
import { db as appDb, type Db } from "~/lib/db";
import { registrations } from "~/lib/db/schema";
import { notifyPromotions } from "~/lib/events/rsvpNotifications.server";
import {
  reconcileWaitlist,
  type PaymentIntentCharger,
} from "~/lib/events/waitlistReconciliation.server";
import { getStripeClient } from "~/lib/stripe.server";
import { processTracked, type WorkTracker } from "@ballast-js/jobs";
import {
  listExpiredHolds,
  listWaitlistedEventTiers,
  updateRegistrationInStatus,
} from "~/lib/repositories/registrations.server";
import { findPaymentOfRegistration } from "~/lib/repositories/payments.server";

// Releases abandoned checkout holds, then reconciles every upcoming tier's
// waitlist — see docs/capacity-holds-design.md (#125). Runs with the same
// full environment as the rest of the app (see appEnvironment in
// sst.config.ts and agent-docs/decisions.md), so it uses the app's own db,
// Stripe and mail clients; expireStaleHolds still takes the db and Stripe
// client as parameters so a test can hand it fakes.

// Narrower than `Pick<Stripe, "paymentIntents">` for the same reason
// PaymentIntentCharger is (see its own comment): `Pick` on a nested
// property keeps that property's *full* interface (every method
// `Stripe.PaymentIntentsResource` has, not just the ones actually called
// here), which forces a test mock to implement methods nothing calls.
// This only adds the one extra method (`cancel`) expireStaleHolds itself
// calls beyond what reconcileWaitlist's `getStripe` thunk already requires
// (which includes `refunds`, for a promotion charged after its hold lapsed).
type StripeForExpiry = PaymentIntentCharger & {
  paymentIntents: {
    cancel(paymentIntentId: string): Promise<Stripe.PaymentIntent>;
  };
};

type HoldRegistration = typeof registrations.$inferSelect;

/**
 * The WorkTracker (@ballast-js/jobs) for abandoned checkout holds:
 * every `awaiting_payment` registration past its `expiresAt`. The marker comes
 * *after* the effect, unlike a claim: cancelling the PaymentIntent is safe to
 * repeat, so nothing is claimed first, and the guarded status change that
 * follows is the completion. Not exclusive: two overlapping runs may both
 * cancel the same PaymentIntent, and only one wins the guarded update.
 */
export function holdExpiryTracker(db: Db): WorkTracker<HoldRegistration> {
  return {
    exclusive: false,
    claim: (now) => listExpiredHolds(db, now),
    // Guarded on status still being awaiting_payment: a webhook may have
    // resolved this registration since it was found.
    complete: async (reg) => {
      await updateRegistrationInStatus(db, reg.id, "awaiting_payment", {
        status: "cancelled",
      });
    },
  };
}

/**
 * Finds every `awaiting_payment` registration past its `expiresAt`,
 * best-effort cancels its Stripe PaymentIntent (so a late payment attempt
 * fails instead of succeeding for a spot that's already gone), and marks it
 * `cancelled` (holdExpiryTracker).
 *
 * Then reconciles the waitlist of every upcoming tier that has one. That is
 * what fills the spots those cancellations freed, and it is also a safety
 * net: reconcileWaitlist is idempotent and works from the database's current
 * state, so a spot freed by something that failed to ask for a promotion
 * (a lost trigger, a capacity an admin raised, a charge that never got
 * made) is filled here within one sweep.
 */
export async function expireStaleHolds(
  db: Db,
  stripe: StripeForExpiry,
  now: Date,
): Promise<{ expiredCount: number; promotedCount: number }> {
  const expired = await processTracked({
    tracker: holdExpiryTracker(db),
    act: async (reg) => {
      const payment = await findPaymentOfRegistration(db, reg.id);
      if (payment?.stripePaymentIntentId) {
        try {
          await stripe.paymentIntents.cancel(payment.stripePaymentIntentId);
        } catch {
          // Already succeeded/canceled by the time the sweep got here — the
          // guarded update in `complete` is what actually decides this
          // registration's fate, not this call succeeding.
        }
      }
    },
    now,
    failureMessage: (count) => `${count} expired hold(s) couldn't be released`,
  });

  const waitlistedTiers = await listWaitlistedEventTiers(db, now);

  // Cascading through several waitlisted people in one sweep run (one
  // person's saved card is expired, the next needs 3DS, the one after that
  // succeeds instantly) is a normal outcome now that promotion can charge a
  // card (#159) — each gets whichever email fits their own outcome.
  let promotedCount = 0;
  for (const { eventId, tierId } of waitlistedTiers) {
    const promotions = await reconcileWaitlist(
      eventId,
      tierId,
      () => stripe,
      db,
      now,
    );
    promotedCount += promotions.length;
    await notifyPromotions(promotions);
  }

  return { expiredCount: expired.length, promotedCount };
}

export const handler = defineSweep("expire-checkout-holds", (now) =>
  expireStaleHolds(appDb, getStripeClient(), now),
);
