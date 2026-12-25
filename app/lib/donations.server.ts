import { db, type DbOrTx } from "~/lib/db";
import {
  insertDonation,
  updateDonationByIntent,
} from "~/lib/repositories/donations.server";

export type CreateDonationIntentResult =
  { ok: true; clientSecret: string } | { error: string };

/**
 * Creates a Stripe PaymentIntent for a one-off public donation (#129,
 * migrated off PayPal, which never tracked donations server-side at all)
 * and records a `donations` row for it. Unlike event registration's
 * createAttendeeRsvp, there's no capacity to hold and no userId — donors
 * aren't required to be logged in.
 */
export async function createDonationIntent(
  amount: number,
  donorEmail: string,
  dbOrTx: DbOrTx = db,
): Promise<CreateDonationIntentResult> {
  if (!Number.isInteger(amount) || amount <= 0) {
    return { error: "Enter a valid donation amount." };
  }

  // Imported dynamically — see rsvp.server.ts's createAttendeeRsvp for why
  // this file avoids a static ~/lib/stripe.server import.
  const { getStripeClient } = await import("~/lib/stripe.server");
  let paymentIntent;
  try {
    paymentIntent = await getStripeClient().paymentIntents.create({
      amount,
      currency: "usd",
      receipt_email: donorEmail,
      metadata: { donation: "true" },
    });
  } catch (e) {
    return {
      error:
        e instanceof Error
          ? e.message
          : "Something went wrong starting your donation.",
    };
  }

  await insertDonation(dbOrTx, {
    stripePaymentIntentId: paymentIntent.id,
    amount,
    currency: "usd",
    status: "pending",
    donorEmail,
  });

  return { ok: true, clientSecret: paymentIntent.client_secret! };
}

/**
 * Records the outcome Stripe reported for a donation's PaymentIntent, from
 * the `payment_intent.succeeded`/`payment_intent.payment_failed` webhooks.
 * Idempotent: setting the same status twice is a no-op.
 */
export async function setDonationStatusByPaymentIntent(
  stripePaymentIntentId: string,
  status: "succeeded" | "failed",
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await updateDonationByIntent(dbOrTx, stripePaymentIntentId, { status });
}
