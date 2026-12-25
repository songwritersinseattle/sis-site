import type { AppAbility } from "~/lib/abilities";
import { db, type DbOrTx } from "~/lib/db";
import { getOrCreateStripeCustomer } from "~/lib/events/stripeCustomer.server";
import { findRequestById } from "~/lib/repositories/registrationRequests.server";

/**
 * Creates a Stripe SetupIntent so an applicant to a priced,
 * approval-required tier can save a card to be charged automatically if
 * their application is accepted, instead of holding funds upfront — same
 * collect-now/charge-later shape as {@link startWaitlistCardSetup}
 * (#156/#158), just for a pending `registrationRequests` row instead of a
 * `registrations` one, since accepting a request is a manual host decision
 * rather than an automatic promotion. `setup_intent.succeeded` (the
 * webhook) is what actually records the resulting payment method on the
 * request, not this function or the client.
 *
 * Safe to call repeatedly for the same request (e.g. retrying after an
 * abandoned setup): each call issues a fresh SetupIntent, and the webhook
 * records whichever one the applicant actually completes.
 */
export async function startApplicationCardSetup(
  requestId: number,
  ability: AppAbility,
  dbOrTx: DbOrTx = db,
): Promise<
  { ok: true; clientSecret: string; setupIntentId: string } | { error: string }
> {
  const req = await findRequestById(dbOrTx, requestId);
  if (!req) return { error: "Application not found" };
  // A request with no user has no one to set up a card for.
  const applicantId = req.userId;
  if (!applicantId || !ability.canOne("update", "RegistrationRequest", req)) {
    return { error: "Not authorized" };
  }
  if (req.status !== "pending") {
    return { error: "This application is no longer pending" };
  }

  try {
    const customerId = await getOrCreateStripeCustomer(applicantId, dbOrTx);
    const { getStripeClient } = await import("~/lib/stripe.server");
    const setupIntent = await getStripeClient().setupIntents.create({
      customer: customerId,
      metadata: { requestId: String(requestId) },
    });
    return {
      ok: true,
      clientSecret: setupIntent.client_secret!,
      setupIntentId: setupIntent.id,
    };
  } catch {
    return { error: "Could not start card setup — please try again" };
  }
}
