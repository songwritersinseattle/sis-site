import { loadStripe, type Stripe } from "@stripe/stripe-js";

// Memoized per Stripe's own guidance to call loadStripe once, outside
// render, rather than on every mount.
let stripePromise: Promise<Stripe | null> | null = null;

export function getStripePromise(
  publishableKey: string,
): Promise<Stripe | null> {
  stripePromise ??= loadStripe(publishableKey);
  return stripePromise;
}
