import type { AppAbility } from "~/lib/abilities";
import { eventLocalSchedule } from "~/lib/events/eventTime";
import type Stripe from "stripe";
import { db, type DbOrTx } from "~/lib/db";
import { effectiveEventInfoFromEvent } from "~/lib/events/effectiveEventInfo";
import type { PaymentMethod, PaymentStatus } from "~/lib/events/display";
import { updateRegistrationInStatus } from "~/lib/repositories/registrations.server";
import {
  deletePayment,
  findPaymentOfRegistration,
  findPaymentWithOwner,
  listPaymentsOfUserWithEvents,
  updatePayment,
  updatePaymentByIntent,
} from "~/lib/repositories/payments.server";

/**
 * Narrower than `Pick<Stripe, "refunds">` — see `PaymentIntentCharger` in
 * waitlistReconciliation.server.ts for why: a test's mock only needs to return a
 * plain `Refund`, not a real SDK response wrapper.
 */
export type Refunder = {
  refunds: {
    create(params: Stripe.RefundCreateParams): Promise<Stripe.Refund>;
  };
};

/**
 * Refunds whatever's left to refund on a registration's Stripe payment, for
 * every path that cancels a registration outside a checkout still in
 * progress (#126): a member cancelling their own confirmed spot
 * (`cancelRsvp`), a host/admin removing someone from the roster
 * (`removeFromRoster`), or an event being cancelled outright
 * (`cancelAllRegistrationsForEvent`).
 *
 * A no-op — not an error — when there's no payment row at all (a free tier,
 * or a performer-roster entry, never has one), or when what's there hasn't
 * actually captured money (`"pending"`/`"failed"`) or has nothing left to
 * return (`"refunded"`, or a `"partially_refunded"` row already refunded in
 * full). Refunding only the amount not already refunded — rather than
 * always the full `amount` — keeps this safe to call even if a partial
 * refund was already issued by some other means (e.g. the Stripe
 * Dashboard).
 *
 * Only optimistically records the resulting `stripeRefundId`; `status` and
 * `refundedAmount` are left to the `charge.refunded` webhook
 * (stripe-webhook.ts), which is the idempotent source of truth for how much
 * has actually come back.
 */
export async function refundRegistrationPayment(
  registrationId: number,
  dbOrTx: DbOrTx,
  getStripe: () => Refunder,
): Promise<void> {
  const payment = await findPaymentOfRegistration(dbOrTx, registrationId);
  if (!payment) return;
  // Money an organizer recorded by hand (cash, check) didn't come through
  // Stripe, so there's nothing to refund here — whoever cancelled the
  // registration has to hand it back themselves (#369).
  if (payment.method !== "stripe" || !payment.stripePaymentIntentId) return;
  if (
    payment.status !== "succeeded" &&
    payment.status !== "partially_refunded"
  ) {
    return;
  }

  const remaining = payment.amount - payment.refundedAmount;
  if (remaining <= 0) return;

  const refund = await getStripe().refunds.create({
    payment_intent: payment.stripePaymentIntentId,
    amount: remaining,
  });

  await updatePayment(dbOrTx, payment.id, { stripeRefundId: refund.id });
}

export type UserPaymentWithEvent = {
  paymentId: number;
  registrationId: number;
  eventId: number;
  title: string;
  date: string;
  tierName: string;
  amount: number;
  currency: string;
  status: PaymentStatus;
  /** "stripe" for card payments; anything else was recorded by an organizer (#369). */
  method: PaymentMethod;
  refundedAmount: number;
  createdAt: Date;
};

/**
 * Every payment ever made by one member, newest first, for the
 * /my-account/payments history page (#128) — a registration's own payment
 * history has no equivalent elsewhere, unlike its RSVP status
 * ({@link getUserRegistrationsWithEvents} in rsvp.server.ts already covers
 * that).
 */
export async function getUserPaymentsWithEvents(
  userId: string,
  dbOrTx: DbOrTx = db,
): Promise<UserPaymentWithEvent[]> {
  const rows = await listPaymentsOfUserWithEvents(dbOrTx, userId);

  return rows.map(
    ({ id, registration: { id: registrationId, tier, event }, ...rest }) => ({
      paymentId: id,
      registrationId,
      eventId: event.id,
      title: effectiveEventInfoFromEvent(event, event.series).title ?? "Event",
      date: eventLocalSchedule(event).date,
      tierName: tier.name,
      ...rest,
    }),
  );
}

const RECEIPT_ELIGIBLE_STATUSES: PaymentStatus[] = [
  "succeeded",
  "refunded",
  "partially_refunded",
];

/**
 * The Stripe-hosted receipt URL for one of a member's own payments, so
 * /my-account/payments can link out to it (#128) rather than building
 * custom receipt rendering. Returns null if the payment doesn't exist,
 * isn't one the `ability` may read, never captured money (a `"pending"` or
 * `"failed"` payment has no charge to show a receipt for), or Stripe can't
 * be reached.
 */
export async function getReceiptUrlForPayment(
  paymentId: number,
  ability: AppAbility,
  dbOrTx: DbOrTx = db,
): Promise<string | null> {
  const row = await findPaymentWithOwner(dbOrTx, paymentId);

  if (
    !row ||
    !ability.canOne("read", "Payment", {
      userId: row.registration.userId,
    }) ||
    !RECEIPT_ELIGIBLE_STATUSES.includes(row.status) ||
    // A manually recorded payment has no Stripe receipt to link to.
    !row.stripePaymentIntentId
  ) {
    return null;
  }

  const { getStripeClient } = await import("~/lib/stripe.server");
  try {
    const intent = await getStripeClient().paymentIntents.retrieve(
      row.stripePaymentIntentId,
      { expand: ["latest_charge"] },
    );
    const charge = intent.latest_charge;
    return charge && typeof charge !== "string" ? charge.receipt_url : null;
  } catch {
    return null;
  }
}

/**
 * Records the outcome Stripe reported for a registration payment's
 * PaymentIntent, from the `payment_intent.succeeded`/
 * `payment_intent.payment_failed` webhooks. Idempotent.
 */
export async function setPaymentStatusByPaymentIntent(
  stripePaymentIntentId: string,
  status: "succeeded" | "failed",
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await updatePaymentByIntent(dbOrTx, stripePaymentIntentId, { status });
}

/**
 * Records a `charge.refunded` webhook against its payment. `refundedAmount`
 * is the charge's cumulative refunded total, not a delta — setting it
 * directly (rather than incrementing) keeps this idempotent across Stripe's
 * webhook retries.
 */
export async function recordPaymentRefund(
  stripePaymentIntentId: string,
  charge: { amount: number; amountRefunded: number },
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await updatePaymentByIntent(dbOrTx, stripePaymentIntentId, {
    status:
      charge.amountRefunded >= charge.amount
        ? "refunded"
        : "partially_refunded",
    refundedAmount: charge.amountRefunded,
  });
}

/**
 * Updates a pending payment's amount to match its PaymentIntent after a
 * coupon is applied or cleared at checkout.
 */
export async function setPaymentAmount(
  paymentId: number,
  amount: number,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await updatePayment(dbOrTx, paymentId, { amount });
}

/**
 * Confirms an `awaiting_payment` registration whose checkout a 100%-off
 * coupon brought to $0: there's no PaymentIntent left to confirm, so the
 * payment row is deleted and the registration confirmed together. Returns
 * whether this call confirmed it — false if it had already left
 * `awaiting_payment` (e.g. the hold expired).
 */
export async function confirmFreeCheckout(
  paymentId: number,
  registrationId: number,
  coupon: { couponId: number; discountAmount: number },
): Promise<boolean> {
  const confirmed = await db.transaction(async (tx) => {
    await deletePayment(tx, paymentId);
    return updateRegistrationInStatus(tx, registrationId, "awaiting_payment", {
      status: "confirmed",
      ...coupon,
    });
  });
  return confirmed != null;
}
