import {
  notifyEventHosts,
  sendHostWaitlistPromotionNotification,
  sendWaitlistPromotion,
  sendWaitlistPromotionPaymentNeeded,
} from "~/lib/events/emails.server";
import { loadEvent } from "~/lib/events/loadEvent.server";
import { PROMOTION_HOLD_HOURS } from "~/lib/events/waitlistReconciliation.server";
import { defineJob } from "./defineJob";
import { findRegistrationById } from "~/lib/repositories/registrations.server";
import { findSucceededPaymentOfRegistration } from "~/lib/repositories/payments.server";
import { findUserById } from "~/lib/repositories/user.server";

/**
 * Emails a waitlisted attendee that reconcileWaitlist promoted them — either
 * confirmed (with the amount charged, if any) or, when their saved card needs
 * help, asked to finish paying within PROMOTION_HOLD_HOURS
 * (docs/capacity-holds-design.md). It reads the registration back instead of
 * trusting the payload, so the email always matches the registration's state
 * when it runs, and a registration that has since moved on (cancelled, hold
 * expired) is a no-op. A duplicate delivery is at worst a repeated email.
 * A failed send throws, so the queue retries it; individual host emails stay
 * best-effort (see notifyEventHosts).
 */
export const sendWaitlistPromotionNotificationJob = defineJob<{
  registrationId: number;
}>({
  name: "sendWaitlistPromotionNotification",
  async handler({ registrationId }, { db }) {
    const registration = await findRegistrationById(db, registrationId);
    if (
      !registration ||
      (registration.status !== "confirmed" &&
        registration.status !== "awaiting_payment")
    ) {
      return;
    }

    const [loaded, attendee] = await Promise.all([
      loadEvent(registration.eventId, db),
      findUserById(db, registration.userId),
    ]);
    if (!loaded || !attendee) return;
    const series = loaded.series ?? null;

    if (registration.status === "awaiting_payment") {
      await sendWaitlistPromotionPaymentNeeded(
        attendee,
        loaded.event,
        series,
        PROMOTION_HOLD_HOURS,
      );
      return;
    }

    const payment = await findSucceededPaymentOfRegistration(
      db,
      registrationId,
    );
    await sendWaitlistPromotion(
      attendee,
      loaded.event,
      series,
      payment?.amount ?? null,
    );
    await notifyEventHosts(
      registration.eventId,
      "hostWaitlistPromotion",
      (host) =>
        sendHostWaitlistPromotionNotification(
          host,
          attendee,
          loaded.event,
          series,
        ),
    );
  },
});
