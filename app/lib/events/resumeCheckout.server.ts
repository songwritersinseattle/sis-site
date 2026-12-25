import { db, type DbOrTx } from "~/lib/db";
import { findNewestPaymentOfRegistration } from "~/lib/repositories/payments.server";

/**
 * Fetches the `client_secret` of a registration's most recent Stripe
 * PaymentIntent, so the event detail page can render `CheckoutForm` on a
 * fresh page load — not only right after the RSVP action's response, which
 * is all it could do before #159. Needed both for a promoted waitlisted
 * attendee arriving via email (#156/#159) and for anyone who simply
 * refreshes mid-checkout. Returns null if there's no payment on file, or
 * if Stripe can't be reached — the caller falls back to the existing
 * "Payment processing…" state either way.
 */
export async function getResumableClientSecret(
  registrationId: number,
  dbOrTx: DbOrTx = db,
): Promise<string | null> {
  const payment = await findNewestPaymentOfRegistration(dbOrTx, registrationId);
  if (!payment?.stripePaymentIntentId) return null;

  const { getStripeClient } = await import("~/lib/stripe.server");
  try {
    const intent = await getStripeClient().paymentIntents.retrieve(
      payment.stripePaymentIntentId,
    );
    return intent.client_secret;
  } catch {
    return null;
  }
}
