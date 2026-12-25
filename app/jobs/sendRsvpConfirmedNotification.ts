import { sendRsvpConfirmedNotifications } from "~/lib/events/rsvpNotifications.server";
import { defineJob } from "./defineJob";
import { findRegistrationById } from "~/lib/repositories/registrations.server";

/**
 * Emails the attendee (and the event's hosts) that a paid registration was
 * confirmed — the follow-up to the payment_intent.succeeded webhook
 * (stripe-webhook.ts), which only records the state change and enqueues
 * this. It reads the registration back rather than trusting the payload, so
 * a duplicate delivery or a registration that has since moved on is a no-op
 * or at worst a repeated email, never a wrong one. A failed send throws, so
 * the queue retries it instead of the failure being swallowed in a webhook
 * that already answered 200.
 */
export const sendRsvpConfirmedNotificationJob = defineJob<{
  registrationId: number;
}>({
  name: "sendRsvpConfirmedNotification",
  async handler({ registrationId }, { db }) {
    const registration = await findRegistrationById(db, registrationId);
    if (
      !registration ||
      registration.status !== "confirmed" ||
      !registration.userId
    ) {
      return;
    }
    await sendRsvpConfirmedNotifications(
      registration.eventId,
      registration.userId,
      db,
    );
  },
});
