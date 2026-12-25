import type { AppAbility } from "~/lib/abilities";
import { db, type DbOrTx } from "~/lib/db";
import {
  cancelRsvp,
  cancelPendingPaymentRegistration,
} from "~/lib/events/rsvp.server";
import type { PromotionResult } from "~/lib/events/rsvp.server";
import { loadEvent } from "~/lib/events/loadEvent.server";
import {
  sendRsvpConfirmation,
  sendRsvpCancellation,
  sendHostRsvpNotification,
  sendHostCancellationNotification,
  notifyEventHosts,
} from "~/lib/events/emails.server";
import { reconcileWaitlist } from "~/lib/events/waitlistReconciliation.server";
import { sendWaitlistPromotionNotificationJob } from "~/jobs/sendWaitlistPromotionNotification";
import { findRegistrationById } from "~/lib/repositories/registrations.server";
import { findLatestPaymentOfRegistration } from "~/lib/repositories/payments.server";
import { findUserById } from "~/lib/repositories/user.server";

/**
 * Sends the same RSVP-confirmed notifications (attendee + hosts) an
 * immediately-confirmed free-tier RSVP gets from events/detail.tsx's
 * action — for a paid registration that just cleared checkout instead.
 * The payment_intent.succeeded webhook (stripe-webhook.ts) is the only
 * place that ever learns this happened, since the attendee's own request
 * returned back when the hold was created, long before Stripe actually
 * captured the charge.
 */
export async function notifyRsvpConfirmed(
  eventId: number,
  userId: string,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await deliverRsvpConfirmed(eventId, userId, dbOrTx, console.error);
}

/**
 * The same notifications as notifyRsvpConfirmed, for a caller that wants a
 * failed send to fail the caller — the confirmation job, whose queue retries
 * a throwing handler. Individual host emails stay best-effort (each is
 * already caught per host in emails.server's notifyEventHosts), so a retry
 * re-sends only the attendee's email and the host lookup, not a host's.
 */
export async function sendRsvpConfirmedNotifications(
  eventId: number,
  userId: string,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await deliverRsvpConfirmed(eventId, userId, dbOrTx, (e) => {
    throw e;
  });
}

async function deliverRsvpConfirmed(
  eventId: number,
  userId: string,
  dbOrTx: DbOrTx,
  onSendError: (e: unknown) => void,
): Promise<void> {
  const [loaded, attendee] = await Promise.all([
    loadEvent(eventId, dbOrTx),
    findUserById(dbOrTx, userId),
  ]);
  if (!loaded || !attendee) return;

  await sendRsvpConfirmation(
    attendee,
    loaded.event,
    loaded.series ?? null,
  ).catch(onSendError);
  await notifyEventHosts(eventId, "hostRsvp", (host) =>
    sendHostRsvpNotification(
      host,
      attendee,
      loaded.event,
      loaded.series ?? null,
      "confirmed",
    ),
  ).catch(onSendError);
}

/**
 * Enqueues the email for each result of a reconcileWaitlist run, which can
 * promote several people at once (for example when a capacity was raised).
 * The send is the job's (sendWaitlistPromotionNotification), so a failed
 * send is retried by the queue rather than lost.
 */
export async function notifyPromotions(
  promotions: PromotionResult[],
): Promise<void> {
  for (const { registrationId } of promotions) {
    await sendWaitlistPromotionNotificationJob.perform({ registrationId });
  }
}

/**
 * Fills whatever room (eventId, tierId) has from its waitlist and emails
 * everyone promoted. For anything that may have opened room without a
 * cancellation — an admin raising a capacity — where there is no cancel path
 * to promote from. Safe to call whenever; see waitlistReconciliation.server.ts.
 */
export async function reconcileWaitlistAndNotify(
  eventId: number,
  tierId: number,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  // Imported dynamically — see rsvp.server.ts's createAttendeeRsvp on why
  // this module avoids a static ~/lib/stripe.server import.
  const { getStripeClient } = await import("~/lib/stripe.server");
  const promotions = await reconcileWaitlist(
    eventId,
    tierId,
    getStripeClient,
    dbOrTx,
  );
  await notifyPromotions(promotions);
}

/**
 * Cancels a registration and sends the same member/host/waitlist-promotion
 * notifications regardless of which page triggered the cancellation (the
 * event detail page or the "My Events" list) — pulled out of the event
 * detail route's action so the two call sites can't drift out of sync.
 *
 * Deliberately kept out of rsvp.server.ts: that module is a plain data
 * layer with no mail/env dependency, imported by routes (e.g.
 * events/manage.tsx, for getEventRegistrants) that have nothing to do with
 * sending email. emails.server.ts sets up a real mail transport (env-
 * validated) at module load, so importing it from rsvp.server.ts would
 * drag that dependency into every one of those unrelated call sites too.
 */
export async function cancelRsvpAndNotify(
  eventId: number,
  registrationId: number,
  currentUser: { id: string; name: string; email: string },
  ability: AppAbility,
  dbOrTx: DbOrTx = db,
): Promise<{ ok: true } | { error: string }> {
  const result = await cancelRsvp(registrationId, ability, dbOrTx);
  if ("error" in result) return result;

  const loaded = await loadEvent(eventId, dbOrTx);
  if (loaded) {
    await sendRsvpCancellation(
      currentUser,
      loaded.event,
      loaded.series ?? null,
      result.previousStatus,
    ).catch(console.error);
    await notifyEventHosts(eventId, "hostCancellation", (host) =>
      sendHostCancellationNotification(
        host,
        currentUser,
        loaded.event,
        loaded.series ?? null,
        result.previousStatus,
      ),
    ).catch(console.error);
  }

  await notifyPromotions(result.promotions);

  return { ok: true };
}

/**
 * Cancels an in-progress checkout (the attendee closed the payment dialog
 * before completing it) and sends the same waitlist-promotion notification
 * cancelRsvpAndNotify does if that release promotes someone — see that
 * function's comment for why this lives here rather than in rsvp.server.ts.
 */
export async function cancelPendingPaymentRegistrationAndNotify(
  eventId: number,
  registrationId: number,
  ability: AppAbility,
  dbOrTx: DbOrTx = db,
): Promise<{ ok: true } | { error: string }> {
  const result = await cancelPendingPaymentRegistration(
    registrationId,
    ability,
    dbOrTx,
  );
  if ("error" in result) return result;

  await notifyPromotions(result.promotions);

  return { ok: true };
}

/**
 * Emails a member the usual RSVP confirmation after an organizer registered
 * them by hand (#369). Not the host notification notifyRsvpConfirmed also
 * sends — the host is the one who just did this.
 */
export async function notifyMemberRegisteredByHost(
  eventId: number,
  userId: string,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  const [loaded, member] = await Promise.all([
    loadEvent(eventId, dbOrTx),
    findUserById(dbOrTx, userId),
  ]);
  if (!loaded || !member) return;
  await sendRsvpConfirmation(member, loaded.event, loaded.series ?? null).catch(
    console.error,
  );
}

/**
 * An organizer cancelling someone else's registration (#369) — the counterpart
 * to the member cancelling their own (cancelRsvpAndNotify). The member is
 * emailed, a freed spot is offered to the waitlist, and no host notification
 * goes out since a host did it.
 *
 * Money that came through Stripe is refunded automatically. Money the
 * organizer recorded by hand (cash, check) can't be, so it's reported back as
 * `manualRefundDue` for the organizer to hand back themselves.
 */
export async function cancelRegistrationAsHostAndNotify(
  eventId: number,
  registrationId: number,
  ability: AppAbility,
  dbOrTx: DbOrTx = db,
): Promise<
  | { ok: true; manualRefundDue: { method: string; amount: number } | null }
  | { error: string }
> {
  // Checked against the registration's own event, not just the route's —
  // the manage middleware only proves the caller can manage *this* event.
  const registration = await findRegistrationById(dbOrTx, registrationId);
  if (!registration || registration.eventId !== eventId) {
    return { error: "That registration isn't part of this event" };
  }

  const payment = await findLatestPaymentOfRegistration(dbOrTx, registrationId);

  // Reuses the member-side cancellation (refund, spot release), authorized by
  // the organizer's own ability to cancel registrations for this event.
  const result = await cancelRsvp(registrationId, ability, dbOrTx);
  if ("error" in result) return result;

  const [loaded, member] = await Promise.all([
    loadEvent(eventId, dbOrTx),
    findUserById(dbOrTx, registration.userId),
  ]);
  if (loaded && member) {
    await sendRsvpCancellation(
      member,
      loaded.event,
      loaded.series ?? null,
      result.previousStatus,
    ).catch(console.error);
  }

  await notifyPromotions(result.promotions);

  const manualRefundDue =
    payment &&
    payment.method !== "stripe" &&
    payment.status === "succeeded" &&
    result.previousStatus === "confirmed"
      ? { method: payment.method, amount: payment.amount }
      : null;
  return { ok: true, manualRefundDue };
}
