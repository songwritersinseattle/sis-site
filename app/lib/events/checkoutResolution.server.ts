import { db, type DbOrTx } from "~/lib/db";
import { notifyPromotions } from "~/lib/events/rsvpNotifications.server";
import { sendRsvpConfirmedNotificationJob } from "~/jobs/sendRsvpConfirmedNotification";
import {
  reconcileWaitlist,
  type PaymentIntentCharger,
} from "~/lib/events/waitlistReconciliation.server";
import { updatePendingRequest } from "~/lib/repositories/registrationRequests.server";
import { updateRegistrationInStatus } from "~/lib/repositories/registrations.server";
import { findPaymentByIntent } from "~/lib/repositories/payments.server";

export type CouponMetadata = {
  couponId: number | null;
  discountAmount: number | null;
};

/**
 * Reads the coupon fields ~/routes/api/checkout-coupon.ts and
 * ~/routes/api/card-setup-coupon.ts stash on a PaymentIntent/SetupIntent's
 * metadata before confirmation, if the payer applied a code — absent for
 * every intent that never had one.
 */
export function parseCouponMetadata(
  metadata: Record<string, string> | null | undefined,
): CouponMetadata {
  const couponId = metadata?.couponId ? Number(metadata.couponId) : null;
  const discountAmount = metadata?.discountAmount
    ? Number(metadata.discountAmount)
    : null;
  return {
    couponId: couponId != null && !isNaN(couponId) ? couponId : null,
    discountAmount:
      discountAmount != null && !isNaN(discountAmount) ? discountAmount : null,
  };
}

// Resolves a payment's `awaiting_payment` registration to `confirmed` or
// `cancelled`. A confirmed checkout is notified by the job the webhook
// enqueues afterwards (enqueueRsvpConfirmedNotification) — the same
// attendee/host emails a free-tier RSVP gets immediately, since the Stripe
// webhook is the only place that ever learns a paid checkout actually
// succeeded. A failed payment instead
// releases the capacity hold it had — see docs/capacity-holds-design.md —
// so it promotes the next waitlisted registrant, same as a cancelled
// confirmed registration does, and emails them the outcome (notifyPromotions,
// rsvpNotifications.server.ts).
//
// `couponMetadata` (set by ~/routes/api/checkout-coupon.ts before the
// PaymentIntent was confirmed, if the attendee applied a code) is only
// written onto the registration on a `confirmed` resolution — this is the
// actual moment a coupon's redemption slot is consumed, deliberately
// deferred from RSVP time to here (see coupons.server.ts's
// resolveCouponForCheckout doc comment). A failed/cancelled payment leaves
// it unconsumed.
export async function resolveAwaitingRegistration(
  paymentIntentId: string,
  resolvedStatus: "confirmed" | "cancelled",
  getStripe: () => PaymentIntentCharger,
  couponMetadata: CouponMetadata = { couponId: null, discountAmount: null },
  dbOrTx: DbOrTx = db,
): Promise<void> {
  const payment = await findPaymentByIntent(dbOrTx, paymentIntentId);
  if (!payment) return;

  const resolved = await updateRegistrationInStatus(
    dbOrTx,
    payment.registrationId,
    "awaiting_payment",
    resolvedStatus === "confirmed"
      ? {
          status: resolvedStatus,
          couponId: couponMetadata.couponId,
          discountAmount: couponMetadata.discountAmount,
        }
      : { status: resolvedStatus },
  );
  if (!resolved) return;

  // A confirmed resolution's notifications are the confirmation job's:
  // see enqueueRsvpConfirmedNotification.
  if (resolvedStatus === "confirmed") return;

  // The cancelled hold freed a spot: fill it (and any other room the tier has)
  // from the waitlist.
  const promotions = await reconcileWaitlist(
    resolved.eventId,
    resolved.tierId,
    getStripe,
    dbOrTx,
  );
  await notifyPromotions(promotions);
}

/**
 * Records the card a waitlisted attendee on a priced tier (#156/#158) or an
 * applicant to a priced, approval-required tier (#171) saved to be charged
 * automatically on promotion/approval — see docs/capacity-holds-design.md.
 * Guarded on status still being "waitlisted"/"pending": if the registration
 * or request moved on before the `setup_intent.succeeded` webhook arrived,
 * there's no reason to keep recording payment methods against it.
 *
 * `couponMetadata` plays the same "one moment coupons get consumed" role as
 * in resolveAwaitingRegistration, for the save-a-card/charge-later flows —
 * see checkout-coupon.ts and card-setup-coupon.ts's doc comments.
 */
export async function recordSavedPaymentMethod(
  target: { registrationId: number } | { requestId: number },
  paymentMethodId: string,
  couponMetadata: CouponMetadata,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  if ("registrationId" in target) {
    await updateRegistrationInStatus(
      dbOrTx,
      target.registrationId,
      "waitlisted",
      { stripePaymentMethodId: paymentMethodId, ...couponMetadata },
    );
    return;
  }
  await updatePendingRequest(dbOrTx, target.requestId, {
    stripePaymentMethodId: paymentMethodId,
    ...couponMetadata,
  });
}

/**
 * Enqueues the job that emails a paid registration's confirmation. Called on
 * every `payment_intent.succeeded` delivery for the intent, not only the one
 * whose resolveAwaitingRegistration actually changed the registration: if
 * that first delivery's enqueue failed, it answers with an error, Stripe
 * redelivers, and the retry finds the registration already confirmed — so
 * this has to enqueue regardless for the redelivery to repair it. The job
 * itself checks the registration is confirmed, so enqueueing for an intent
 * that never resolved to confirmed is harmless.
 */
export async function enqueueRsvpConfirmedNotification(
  paymentIntentId: string,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  const payment = await findPaymentByIntent(dbOrTx, paymentIntentId);
  if (!payment) return;
  await sendRsvpConfirmedNotificationJob.perform({
    registrationId: payment.registrationId,
  });
}
