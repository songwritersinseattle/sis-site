import { db, type DbOrTx } from "~/lib/db";
import { findUserById, updateUser } from "~/lib/repositories/user.server";

/**
 * Returns the user's Stripe Customer id, creating one if this is their
 * first time saving a card off-session — a waitlist (#156/#158) or a
 * priced approval-required tier's application (#171). Shared rather than
 * duplicated between those two card-collecting flows.
 */
export async function getOrCreateStripeCustomer(
  userId: string,
  dbOrTx: DbOrTx = db,
): Promise<string> {
  const existing = await findUserById(dbOrTx, userId);
  if (!existing) throw new Response("User not found", { status: 404 });
  if (existing.stripeCustomerId) return existing.stripeCustomerId;

  const { getStripeClient } = await import("~/lib/stripe.server");
  const customer = await getStripeClient().customers.create({
    email: existing.email,
    name: existing.name,
    metadata: { userId },
  });
  await updateUser(dbOrTx, userId, { stripeCustomerId: customer.id });
  return customer.id;
}
