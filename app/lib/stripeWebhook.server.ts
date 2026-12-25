import type Stripe from "stripe";
import { db } from "~/lib/db";
import { isWorkCompleted } from "~/lib/repositories/workClaims.server";
import { getStripeClient } from "~/lib/stripe.server";
import { claimWork, completeWork, releaseWork } from "~/lib/workClaims.server";

/** The `work_claims` scope that remembers which events have been handled */
export const CLAIM_SCOPE = "stripeWebhook";
/** Longer than the web function's timeout, so a delivery that's still being handled keeps its claim */
const CLAIM_LEASE_MS = 60_000;

/**
 * Checks the signature against each secret in STRIPE_WEBHOOK_SECRET, a comma-separated list. While the secret is being
 * rotated there are two endpoints, each signing with its own (see sis-infra's docs/rotating-stripe-webhook-secrets.md).
 */
export function verifyEvent(
  payload: string,
  signature: string,
  secrets: string,
): Stripe.Event | null {
  for (const secret of secrets.split(",")) {
    try {
      return getStripeClient().webhooks.constructEvent(
        payload,
        signature,
        secret.trim(),
      );
    } catch {
      // Try the next one
    }
  }
  return null;
}

/**
 * Runs `handle` unless this event has been handled already ("done"), or another delivery of it is being handled right
 * now ("busy"). If `handle` throws, the event can be handled again.
 */
export async function handleOnce(
  eventId: string,
  handle: () => Promise<void>,
): Promise<"handled" | "done" | "busy"> {
  const [claimed] = await claimWork(CLAIM_SCOPE, [eventId], {
    now: new Date(),
    leaseMs: CLAIM_LEASE_MS,
  });
  if (!claimed) {
    return (await isWorkCompleted(db, CLAIM_SCOPE, eventId)) ? "done" : "busy";
  }
  try {
    await handle();
  } catch (error) {
    await releaseWork(CLAIM_SCOPE, eventId);
    throw error;
  }
  await completeWork(CLAIM_SCOPE, eventId, new Date());
  return "handled";
}
