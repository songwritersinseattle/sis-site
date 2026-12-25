import Stripe from "stripe";
import { env } from "~/lib/env";

// STRIPE_SECRET_KEY is optional until the Stripe account exists (#121), and
// the Stripe SDK throws immediately if constructed with an empty key — so
// this constructs lazily, on first actual use, rather than at module load.
// That keeps every route that imports this module (even ones that only need
// stripe.webhooks, like the webhook handler) from crashing on import before
// a real key is configured.
let client: Stripe | undefined;

export function getStripeClient(): Stripe {
  client ??= new Stripe(env.STRIPE_SECRET_KEY ?? "");
  return client;
}
