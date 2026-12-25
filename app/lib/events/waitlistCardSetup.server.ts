import type { AppAbility } from "~/lib/abilities";
import { db, type DbOrTx } from "~/lib/db";
import { getOrCreateStripeCustomer } from "~/lib/events/stripeCustomer.server";
import { findRegistrationById } from "~/lib/repositories/registrations.server";

/**
 * Creates a Stripe SetupIntent so a waitlisted attendee on a priced tier can
 * save a card to be charged automatically if promoted, instead of holding
 * funds upfront (a manual-capture hold only lasts 7-30 days, too short for
 * a waitlist that can stay open for weeks) — see #156/#158 and
 * docs/capacity-holds-design.md. `setup_intent.succeeded` (the webhook)
 * is what actually records the resulting payment method on the
 * registration, not this function or the client — same
 * drive-from-the-webhook pattern the checkout flow already uses.
 *
 * Safe to call repeatedly for the same registration (e.g. retrying after an
 * abandoned setup): each call issues a fresh SetupIntent, and the webhook
 * records whichever one the user actually completes.
 */
export async function startWaitlistCardSetup(
  registrationId: number,
  ability: AppAbility,
  dbOrTx: DbOrTx = db,
): Promise<
  { ok: true; clientSecret: string; setupIntentId: string } | { error: string }
> {
  const reg = await findRegistrationById(dbOrTx, registrationId);
  if (!reg) return { error: "Registration not found" };
  if (!ability.canOne("update", "Registration", reg)) {
    return { error: "Not authorized" };
  }
  if (reg.status !== "waitlisted") {
    return { error: "This registration is no longer waitlisted" };
  }

  try {
    const customerId = await getOrCreateStripeCustomer(reg.userId, dbOrTx);
    const { getStripeClient } = await import("~/lib/stripe.server");
    const setupIntent = await getStripeClient().setupIntents.create({
      customer: customerId,
      metadata: { registrationId: String(registrationId) },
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
