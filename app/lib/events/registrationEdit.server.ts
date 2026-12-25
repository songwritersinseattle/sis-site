import { db, type DbOrTx } from "~/lib/db";
import type { ManualPaymentMethod } from "~/lib/events/manualRegistration.server";
import {
  parseRegistrationAdditionalInfo,
  registrationAdditionalInfoSchema,
} from "~/lib/events/registrationInfo";
import { getEventTierFields } from "~/lib/events/tiers.server";
import {
  findRegistrationById,
  updateRegistration,
} from "~/lib/repositories/registrations.server";
import {
  deletePayment,
  findLatestPaymentOfRegistration,
  insertPayment,
  updatePayment,
} from "~/lib/repositories/payments.server";

export type ManualPaymentEdit = {
  method: ManualPaymentMethod;
  /** Cents. */
  amount: number;
  status: "succeeded" | "refunded";
};

/**
 * Corrects an existing attendee's registration from the organizer's side
 * (#369): their notes, their answers to the tier's questions, and — if the
 * payment was recorded by hand — how much was paid, how, and whether it has
 * since been handed back.
 *
 * `payment` is `undefined` to leave payment alone (the form sends nothing for
 * a Stripe payment: Stripe is the source of truth for those and the webhooks
 * keep them in sync, so they can't be edited here), `null` to say no manual
 * payment was received (removing a mistaken record), or the corrected values.
 * A registration with no payment yet can be given one the same way.
 */
export async function updateRegistrationDetails(
  input: {
    eventId: number;
    registrationId: number;
    recordedByUserId: string;
    notes: string | null;
    answers: Record<string, string | null>;
    payment?: ManualPaymentEdit | null;
  },
  dbOrTx: DbOrTx = db,
): Promise<{ ok: true } | { error: string }> {
  return dbOrTx.transaction(async (tx) => {
    const registration = await findRegistrationById(tx, input.registrationId);
    // Checked against the registration's own event, not just the route's —
    // the manage middleware only proves the caller can manage *this* event.
    if (!registration || registration.eventId !== input.eventId) {
      return { error: "That registration isn't part of this event" };
    }
    if (registration.status === "cancelled") {
      return { error: "A cancelled registration can't be edited" };
    }

    const fields = await getEventTierFields(
      registration.eventId,
      registration.tierId,
      tx,
    );
    // Only the tier's own questions are accepted, so a crafted request can't
    // stash arbitrary keys in the registration's answers.
    const answers = Object.fromEntries(
      fields.map((field) => [
        field.slug,
        input.answers[field.slug]?.trim() || null,
      ]),
    );
    const missing = fields
      .filter((field) => field.required && !answers[field.slug])
      .map((field) => `${field.label} is required`);
    if (missing.length > 0) return { error: missing.join(", ") };

    const latestPayment = await findLatestPaymentOfRegistration(
      tx,
      registration.id,
    );
    if (input.payment !== undefined && latestPayment?.method === "stripe") {
      return {
        error:
          "This was paid through Stripe, so its payment can't be edited here",
      };
    }

    await updateRegistration(tx, registration.id, {
      notes: input.notes,
      additionalInfo: registrationAdditionalInfoSchema.parse({
        ...parseRegistrationAdditionalInfo(registration.additionalInfo),
        answers,
      }),
    });

    if (input.payment === undefined) return { ok: true as const };

    if (input.payment === null) {
      if (latestPayment) {
        await deletePayment(tx, latestPayment.id);
      }
      return { ok: true as const };
    }

    const values = {
      method: input.payment.method,
      amount: input.payment.amount,
      status: input.payment.status,
      refundedAmount:
        input.payment.status === "refunded" ? input.payment.amount : 0,
    };
    if (latestPayment) {
      await updatePayment(tx, latestPayment.id, values);
    } else {
      await insertPayment(tx, {
        registrationId: registration.id,
        currency: "usd",
        recordedByUserId: input.recordedByUserId,
        ...values,
      });
    }
    return { ok: true as const };
  });
}
