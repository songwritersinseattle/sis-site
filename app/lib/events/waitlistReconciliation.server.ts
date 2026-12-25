import Stripe from "stripe";
import { db, type DbOrTx } from "~/lib/db";
import { registrations, user } from "~/lib/db/schema";
import {
  countHeldSpots,
  getEffectiveTierCapacity,
  lockTierCapacity,
} from "~/lib/events/capacity.server";
import { computeDiscountAmount } from "~/lib/events/couponMath";
import { effectiveEventInfoFromEvent } from "~/lib/events/effectiveEventInfo";
import { getEffectiveTierPriceForEvent } from "~/lib/events/pricing.server";
import {
  refundRegistrationPayment,
  type Refunder,
} from "~/lib/events/payments.server";
import { eventTitleStatementDescriptorSuffix } from "~/lib/events/statementDescriptor";
import { processTracked, type WorkTracker } from "@ballast-js/jobs";
import { errors } from "~/lib/errors";
import { findSeriesById } from "~/lib/repositories/eventSeries.server";
import { findEventById } from "~/lib/repositories/events.server";
import {
  listUnchargedHolds,
  listWaitlisted,
  updateRegistrationInStatus,
} from "~/lib/repositories/registrations.server";
import { findCouponById } from "~/lib/repositories/coupons.server";
import {
  findPaymentByIntent,
  insertPayment,
} from "~/lib/repositories/payments.server";
import { findUserById } from "~/lib/repositories/user.server";

/**
 * Narrower than `Pick<Stripe, "paymentIntents">` would be: the real SDK
 * method returns `Stripe.Response<Stripe.PaymentIntent>` (a `PaymentIntent`
 * plus response metadata like `lastResponse`), which a real `Stripe` client
 * satisfies structurally, but which a test's mock has no reason to bother
 * constructing when it only needs to return a plain `PaymentIntent`.
 */
export type PaymentIntentCharger = {
  paymentIntents: {
    create(
      params: Stripe.PaymentIntentCreateParams,
      options?: Stripe.RequestOptions,
    ): Promise<Stripe.PaymentIntent>;
  };
} & Refunder;

/**
 * How long a promoted waitlisted attendee has to finish paying — their
 * saved card was declined, or needs additional authentication — before the
 * #160 cron sweep cascades to the next person. Longer than
 * CHECKOUT_HOLD_MINUTES (rsvp.server.ts) since this is an async "check your
 * email" flow, not someone actively mid-checkout on the page.
 */
export const PROMOTION_HOLD_HOURS = 24;

export type PromotionResult = {
  registrationId: number;
  outcome: "confirmed" | "awaiting_payment";
};

/**
 * One idempotency key per registration: it can only be promoted from
 * "waitlisted" once, so every attempt at it is a retry of the same charge.
 * Stripe keeps keys for at least 24 hours, which comfortably covers a
 * job-queue retry window.
 */
export function promotionIdempotencyKey(registrationId: number): string {
  return `waitlist-promotion-${registrationId}`;
}

/*
 * Waitlist promotion as a reconciliation, not an event handler.
 *
 * reconcileWaitlist(eventId, tierId) answers "is there room, and is anyone
 * waiting?" from the database every time it runs, and fills whatever room
 * there is from the front of the waitlist. It doesn't matter why it was
 * called or how many times: a second run finds the room already used and
 * does nothing. That is what makes it safe to call from anything that might
 * have freed a spot (a cancellation, a failed payment, an expired hold, an
 * admin raising a capacity), from a retried job, and from a periodic sweep
 * that catches anything those missed.
 *
 * It is the lifecycle in @ballast-js/jobs (waitlistTracker below is
 * its tracker): finish what a crashed run left, claim, then act on each claim.
 * A promotion has two phases so no Stripe call happens while holding a lock:
 *
 *  1. Claim. A short transaction, serialized per (event, tier) by
 *     lockTierCapacity, checks capacity and moves the oldest eligible
 *     waitlisted registrations that fit out of "waitlisted". A free
 *     registration is confirmed on the spot. A priced one becomes an `awaiting_payment` hold
 *     (PROMOTION_HOLD_HOURS), which counts toward capacity immediately, so a
 *     concurrent reconcile or RSVP sees the spot as taken before the card is
 *     touched.
 *  2. Charge. Outside any lock, an off-session PaymentIntent for the saved
 *     card, keyed by promotionIdempotencyKey so a repeat is a replay, never a
 *     second charge. Success confirms the hold; a decline or an
 *     authentication request leaves it for the attendee to finish.
 *
 * A crash between the phases leaves a hold with a saved card and no payment
 * row. Every reconcile finishes those first, which the idempotency key makes
 * safe, and the hold's expiry is the backstop.
 */

type UserRow = typeof user.$inferSelect;
type RegistrationRow = typeof registrations.$inferSelect;

type Charge = {
  registration: RegistrationRow;
  attendee: UserRow;
  finalAmount: number;
  discountAmount: number | null;
};

type Claim =
  | { kind: "confirmed"; registration: RegistrationRow }
  | ({ kind: "charge" } & Charge);

/**
 * What a registration pays for a promotion. A coupon applied at waitlist-join
 * time (card-setup-coupon.ts) is honored unconditionally, without re-checking
 * it's still active or under its redemption limit: it was already
 * authorized (see coupons.server.ts's resolveCouponForCheckout) and its slot
 * consumed when `setup_intent.succeeded` recorded it. Recomputed from the
 * price each time rather than trusting a stored discountAmount, matching
 * roster.server.ts's approval charge.
 */
async function amountFor(
  price: number | null,
  couponId: number | null,
  dbOrTx: DbOrTx,
): Promise<{ finalAmount: number | null; discountAmount: number | null }> {
  if (price === null || price <= 0 || couponId == null) {
    return { finalAmount: price, discountAmount: null };
  }
  const coupon = await findCouponById(dbOrTx, couponId);
  if (!coupon) return { finalAmount: price, discountAmount: null };
  const discountAmount = computeDiscountAmount(price, coupon);
  return { finalAmount: price - discountAmount, discountAmount };
}

/**
 * Claims the oldest eligible waitlisted registrations that fit in the tier's
 * free capacity, all in one transaction under the capacity lock. A priced
 * registration without a saved card (setup never completed) or a Stripe
 * customer is skipped rather than blocking everyone behind it — #158's UI
 * already prompts that attendee to add a card next time they look.
 *
 * Claiming them all at once gives the same result as claiming one, charging
 * it, and claiming the next: a claimed registration takes a spot (confirmed,
 * or a hold that counts toward capacity) whatever then happens to its charge,
 * so no charge can free a spot for the next claim to use.
 */
async function claimWaitlisted(
  eventId: number,
  tierId: number,
  price: number | null,
  now: Date,
  dbOrTx: DbOrTx,
): Promise<Claim[]> {
  return dbOrTx.transaction(async (tx) => {
    await lockTierCapacity(eventId, tierId, tx);

    const event = await findEventById(tx, eventId);
    if (!event || event.status === "cancelled") return [];

    const capacity = await getEffectiveTierCapacity(
      eventId,
      tierId,
      event.seriesId,
      tx,
    );
    let room =
      capacity === null
        ? Infinity
        : capacity - (await countHeldSpots(eventId, tierId, now, tx));
    if (room <= 0) return [];

    const waiting = await listWaitlisted(tx, eventId, tierId);

    const claims: Claim[] = [];
    for (const registration of waiting) {
      if (room <= 0) break;
      const attendee = await findUserById(tx, registration.userId);
      const { finalAmount, discountAmount } = await amountFor(
        price,
        registration.couponId,
        tx,
      );

      if (finalAmount === null || finalAmount <= 0) {
        const row = await updateRegistrationInStatus(
          tx,
          registration.id,
          "waitlisted",
          { status: "confirmed", discountAmount },
        );
        if (!row) continue;
        claims.push({ kind: "confirmed", registration });
        room -= 1;
        continue;
      }

      if (!registration.stripePaymentMethodId || !attendee?.stripeCustomerId) {
        continue;
      }
      const expiresAt = new Date(
        now.getTime() + PROMOTION_HOLD_HOURS * 60 * 60 * 1000,
      );
      const row = await updateRegistrationInStatus(
        tx,
        registration.id,
        "waitlisted",
        { status: "awaiting_payment", expiresAt, discountAmount },
      );
      if (!row) continue;
      claims.push({
        kind: "charge",
        registration,
        attendee,
        finalAmount,
        discountAmount,
      });
      room -= 1;
    }
    return claims;
  });
}

/**
 * Promotion holds a previous run claimed but never charged: still live, a
 * saved card on file (an ordinary checkout hold never has one), and no
 * payment row yet.
 */
async function unchargedPromotionHolds(
  eventId: number,
  tierId: number,
  price: number | null,
  now: Date,
  dbOrTx: DbOrTx,
): Promise<Charge[]> {
  const holds = await listUnchargedHolds(dbOrTx, eventId, tierId, now);

  const charges: Charge[] = [];
  for (const registration of holds) {
    const attendee = await findUserById(dbOrTx, registration.userId);
    const { finalAmount, discountAmount } = await amountFor(
      price,
      registration.couponId,
      dbOrTx,
    );
    if (
      !attendee?.stripeCustomerId ||
      finalAmount === null ||
      finalAmount <= 0
    ) {
      continue;
    }
    charges.push({ registration, attendee, finalAmount, discountAmount });
  }
  return charges;
}

async function statementDescriptorSuffix(
  eventId: number,
  dbOrTx: DbOrTx,
): Promise<string | undefined> {
  const event = await findEventById(dbOrTx, eventId);
  const series = event?.seriesId
    ? await findSeriesById(dbOrTx, event.seriesId)
    : null;
  const title = event ? effectiveEventInfoFromEvent(event, series).title : null;
  return title ? eventTitleStatementDescriptorSuffix(title) : undefined;
}

/**
 * Refunds a promotion charge that succeeded after the registration stopped
 * awaiting payment. It must not stop the rest of the reconcile, so a failure
 * is reported (the payment stays recorded and unrefunded, for someone to
 * refund by hand) rather than thrown.
 */
async function refundOrphanedPromotion(
  registrationId: number,
  paymentIntentId: string,
  getStripe: () => Refunder,
  dbOrTx: DbOrTx,
): Promise<void> {
  try {
    await refundRegistrationPayment(registrationId, dbOrTx, getStripe);
  } catch (error) {
    console.error(
      `Waitlist promotion charged registration ${registrationId} (${paymentIntentId}) after it stopped awaiting payment, and refunding it failed:`,
      error,
    );
    errors.report(error, {
      tags: { area: "waitlistPromotionRefund" },
      extra: { registrationId, paymentIntentId },
    });
  }
}

/**
 * Charges a claimed promotion's saved card and records the outcome. Returns
 * null when there is nothing to report: Stripe couldn't be reached (the hold
 * stays, uncharged, for the next reconcile), or another run already recorded
 * this PaymentIntent.
 */
async function chargePromotion(
  charge: Charge,
  tierId: number,
  suffix: string | undefined,
  getStripe: () => PaymentIntentCharger,
  dbOrTx: DbOrTx,
): Promise<PromotionResult | null> {
  const { registration, attendee, finalAmount, discountAmount } = charge;

  let intent: Stripe.PaymentIntent;
  try {
    intent = await getStripe().paymentIntents.create(
      {
        amount: finalAmount,
        currency: "usd",
        customer: attendee.stripeCustomerId!,
        payment_method: registration.stripePaymentMethodId!,
        off_session: true,
        confirm: true,
        statement_descriptor_suffix: suffix,
        metadata: {
          registrationId: String(registration.id),
          eventId: String(registration.eventId),
          tierId: String(tierId),
          // Tells the webhook's payment_intent.payment_failed handler this
          // came from an off-session promotion charge, not the original
          // on-session checkout flow — see that handler's comment for why
          // that distinction matters.
          promotionAttempt: "true",
          // If this needs additional authentication and stays
          // awaiting_payment, the payment_intent.succeeded webhook's
          // resolveAwaitingRegistration overwrites couponId/discountAmount
          // from this same metadata when it eventually resolves — without
          // this, it would wrongly null out the coupon already recorded on
          // this registration at waitlist-join time.
          ...(registration.couponId != null
            ? {
                couponId: String(registration.couponId),
                discountAmount: String(discountAmount),
              }
            : {}),
        },
      },
      { idempotencyKey: promotionIdempotencyKey(registration.id) },
    );
  } catch (err) {
    if (err instanceof Stripe.errors.StripeError && err.payment_intent) {
      intent = err.payment_intent;
    } else {
      // Couldn't even get a PaymentIntent back (network or config, not a
      // decline). The hold stays and the next reconcile retries the same
      // keyed charge.
      return null;
    }
  }

  const succeeded = intent.status === "succeeded";
  const recorded = await dbOrTx.transaction(async (tx) => {
    // A concurrent run replaying the same keyed charge got the same intent
    // and may have recorded it already.
    const existing = await findPaymentByIntent(tx, intent.id);
    if (existing) return "already" as const;

    let confirmed = false;
    if (succeeded) {
      const row = await updateRegistrationInStatus(
        tx,
        registration.id,
        "awaiting_payment",
        { status: "confirmed", discountAmount },
      );
      confirmed = row != null;
    }
    // Recorded even if the hold was cancelled while the charge was in
    // flight: the money moved, and the payment row is how it is found again.
    await insertPayment(tx, {
      registrationId: registration.id,
      stripePaymentIntentId: intent.id,
      amount: finalAmount,
      currency: "usd",
      status: succeeded ? "succeeded" : "pending",
    });
    return succeeded && !confirmed ? ("orphaned" as const) : ("ok" as const);
  });

  if (recorded === "already") return null;
  if (recorded === "orphaned") {
    // The hold was cancelled while the charge was in flight (the sweep let it
    // expire, or the attendee cancelled), so they were charged for a spot
    // they no longer have. The payment is recorded; give the money back.
    await refundOrphanedPromotion(
      registration.id,
      intent.id,
      getStripe,
      dbOrTx,
    );
    return null;
  }
  return {
    registrationId: registration.id,
    outcome: succeeded ? "confirmed" : "awaiting_payment",
  };
}

/**
 * The WorkTracker (@ballast-js/jobs) for a tier's waitlist, whose
 * progress is each registration's own status, so there is nothing separate to
 * complete or release: a claim moves it out of "waitlisted", and the charge's
 * own write records the outcome. A hold a run claimed and never charged (still
 * live, a saved card, no payment row) is the unfinished work a later run
 * finds. Not exclusive: that scan can't tell a crashed run from one still
 * charging, so two runs may both charge the same hold, which the idempotency
 * key and the unique payment make a replay.
 */
export function waitlistTracker(
  eventId: number,
  tierId: number,
  price: number | null,
  dbOrTx: DbOrTx,
): WorkTracker<Claim> {
  return {
    exclusive: false,
    async unfinished(now) {
      const holds = await unchargedPromotionHolds(
        eventId,
        tierId,
        price,
        now,
        dbOrTx,
      );
      return holds.map((hold) => ({ kind: "charge" as const, ...hold }));
    },
    claim: (now) => claimWaitlisted(eventId, tierId, price, now, dbOrTx),
  };
}

/**
 * Fills any free capacity in (eventId, tierId) from its waitlist, oldest
 * first, and returns one result per attendee who was promoted or is now
 * being asked to finish paying. Safe to call at any time, any number of
 * times; see the comment at the top of this file.
 *
 * `getStripe` is a thunk so that a free tier, or a tier with nobody to
 * charge, never builds a Stripe client at all.
 */
export async function reconcileWaitlist(
  eventId: number,
  tierId: number,
  getStripe: () => PaymentIntentCharger,
  dbOrTx: DbOrTx = db,
  now: Date = new Date(),
): Promise<PromotionResult[]> {
  const price = await getEffectiveTierPriceForEvent(eventId, tierId, dbOrTx);

  let suffix: Promise<string | undefined> | undefined;
  const results = await processTracked({
    tracker: waitlistTracker(eventId, tierId, price, dbOrTx),
    act: async (claim): Promise<PromotionResult | null> => {
      if (claim.kind === "confirmed") {
        return { registrationId: claim.registration.id, outcome: "confirmed" };
      }
      suffix ??= statementDescriptorSuffix(eventId, dbOrTx);
      return chargePromotion(claim, tierId, await suffix, getStripe, dbOrTx);
    },
    now,
    failureMessage: (count) =>
      `${count} waitlist promotion(s) failed for event ${eventId}, tier ${tierId}`,
  });
  return results.filter((result) => result !== null);
}
