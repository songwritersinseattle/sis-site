import { db, type DbOrTx } from "~/lib/db";
import {
  countHeldSpots,
  getEffectiveTierCapacity,
  lockTierCapacity,
} from "~/lib/events/capacity.server";
import {
  findActiveRegistration,
  insertRegistration,
} from "~/lib/repositories/registrations.server";
import { insertPayment } from "~/lib/repositories/payments.server";
import { findUserById } from "~/lib/repositories/user.server";

export const MANUAL_PAYMENT_METHODS = ["cash", "check", "other"] as const;
export type ManualPaymentMethod = (typeof MANUAL_PAYMENT_METHODS)[number];

/**
 * Registers a site member for a plain RSVP tier on an organizer's behalf
 * (#369) — e.g. someone who paid in cash at the door — skipping the Stripe
 * checkout and recording the payment as received out-of-band instead.
 *
 * The registration is confirmed immediately. A payment row is written only
 * when `payment.amount` is positive, with `method` saying how it arrived and
 * `recordedByUserId` who took it, so cash can be reconciled afterwards.
 *
 * Capacity is respected unless `overrideCapacity` is set: an organizer
 * squeezing in one more person is a deliberate decision, not something to
 * block outright.
 */
export async function registerMemberManually(
  input: {
    eventId: number;
    tierId: number;
    seriesId: number | null;
    userId: string;
    recordedByUserId: string;
    payment: { method: ManualPaymentMethod; amount: number } | null;
    overrideCapacity: boolean;
    notes?: string | null;
  },
  dbOrTx: DbOrTx = db,
): Promise<{ ok: true; registrationId: number } | { error: string }> {
  return dbOrTx.transaction(async (tx) => {
    // Held for the rest of this transaction so the capacity check and the
    // insert it gates can't interleave with another RSVP or a waitlist
    // promotion for the same tier.
    await lockTierCapacity(input.eventId, input.tierId, tx);

    const member = await findUserById(tx, input.userId);
    if (!member) return { error: "That member account doesn't exist" };

    // registrations_active_unique would throw on a duplicate anyway; checked
    // up front so the organizer gets a readable message instead of a 500.
    const alreadyRegistered = await findActiveRegistration(
      tx,
      input.eventId,
      input.tierId,
      input.userId,
    );
    if (alreadyRegistered) {
      return { error: `${member.name} is already registered for this tier` };
    }

    if (!input.overrideCapacity) {
      const capacity = await getEffectiveTierCapacity(
        input.eventId,
        input.tierId,
        input.seriesId,
        tx,
      );
      if (capacity !== null) {
        const heldCount = await countHeldSpots(
          input.eventId,
          input.tierId,
          new Date(),
          tx,
        );
        if (heldCount >= capacity) {
          return {
            error:
              "This tier is full. Tick “Register even though it's full” to add them anyway.",
          };
        }
      }
    }

    const registration = await insertRegistration(tx, {
      eventId: input.eventId,
      tierId: input.tierId,
      userId: input.userId,
      status: "confirmed",
      notes: input.notes ?? null,
    });

    if (input.payment && input.payment.amount > 0) {
      await insertPayment(tx, {
        registrationId: registration.id,
        method: input.payment.method,
        amount: input.payment.amount,
        currency: "usd",
        status: "succeeded",
        recordedByUserId: input.recordedByUserId,
      });
    }

    return { ok: true as const, registrationId: registration.id };
  });
}
