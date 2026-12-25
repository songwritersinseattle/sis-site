import type { AppAbility } from "~/lib/abilities";
import { getUserPhotoUrls } from "~/lib/userPhotos.server";
import {
  onlineDetailsFromEffective,
  type OnlineDetails,
} from "~/lib/events/onlineDetails";
import { db, type DbOrTx } from "~/lib/db";
import { getBannerUrls } from "~/lib/events/banners.server";
import { eventLocalSchedule } from "~/lib/events/eventTime";
import { getLinkableProfileIds } from "~/lib/users.server";
import { registrationRequests, registrations } from "~/lib/db/schema";
import {
  countHeldSpots,
  getEffectiveTierCapacity,
  getEffectiveTierRegistrationOpen,
  lockTierCapacity,
} from "~/lib/events/capacity.server";
import { getEffectiveTierPrice } from "~/lib/events/pricing.server";
import { effectiveEventInfoFromEvent } from "~/lib/events/effectiveEventInfo";
import { eventTitleStatementDescriptorSuffix } from "~/lib/events/statementDescriptor";
import type { PaymentMethod, PaymentStatus } from "~/lib/events/display";
import type { LocationValue } from "~/lib/events/location";
import { refundRegistrationPayment } from "~/lib/events/payments.server";
import {
  reconcileWaitlist,
  type PromotionResult,
} from "~/lib/events/waitlistReconciliation.server";
import { getEventTierFields } from "~/lib/events/tiers.server";
import {
  answersForDisplay,
  parseRegistrationAdditionalInfo,
  registrationAdditionalInfoSchema,
  type AnswerDisplay,
} from "~/lib/events/registrationInfo";
import {
  findPendingRequest,
  findRequestById,
  listPendingRequestsOfUserWithEvents,
  updateRequest,
} from "~/lib/repositories/registrationRequests.server";
import { findSeriesById } from "~/lib/repositories/eventSeries.server";
import { findEventById } from "~/lib/repositories/events.server";
import {
  findRegistrationById,
  insertRegistration,
  listActiveRegistrationsOfEvent,
  listActiveRegistrationsOfUserWithEvents,
  listConfirmedWithUserContact,
  listConfirmedWithUserName,
  listRegistrantRows,
  listRegistrationsOfUserForEvent,
  listRegistrationsOfUserWithEvents,
  listTierStatusesOfEvent,
  updateRegistration,
  updateRegistrationInStatus,
} from "~/lib/repositories/registrations.server";
import {
  findPaymentOfRegistration,
  insertPayment,
} from "~/lib/repositories/payments.server";

export type { PromotionResult } from "~/lib/events/waitlistReconciliation.server";

// How long an "awaiting_payment" hold reserves a capacity slot before it
// stops counting and becomes fair game for the #125 cron sweep
// (app/handlers/expire-checkout-holds.ts) to release — see
// docs/capacity-holds-design.md.
export const CHECKOUT_HOLD_MINUTES = 15;

export async function createAttendeeRsvp(
  eventId: number,
  tierId: number,
  userId: string,
  seriesId: number | null,
  dbOrTx: DbOrTx = db,
  // Answers to the tier's database-driven registrationTierFields (#174) —
  // defaults to {} for a tier with no fields configured.
  answers: Record<string, string | null> = {},
): Promise<
  | { ok: true }
  | { status: "waitlisted"; registrationId: number; requiresCard: boolean }
  | { status: "awaiting_payment"; registrationId: number; clientSecret: string }
  | { error: string }
> {
  // Read outside the transaction — price isn't subject to the same
  // concurrent-capacity race the transaction below guards against.
  const price = await getEffectiveTierPrice(eventId, tierId, seriesId, dbOrTx);
  const additionalInfo = registrationAdditionalInfoSchema.parse({ answers });

  const claimResult = await dbOrTx.transaction(async (tx) => {
    // Held for the rest of this transaction, so the capacity check below and
    // the insert it gates can't interleave with another RSVP's or a waitlist
    // promotion's for the same tier.
    await lockTierCapacity(eventId, tierId, tx);
    const event = await findEventById(tx, eventId);
    if (!event?.registrationOpen) {
      return { error: "Registration is closed for this event" };
    }
    if (!(await getEffectiveTierRegistrationOpen(eventId, tierId, tx))) {
      return { error: "Registration is closed for this tier" };
    }

    const capacity = await getEffectiveTierCapacity(
      eventId,
      tierId,
      seriesId,
      tx,
    );

    const now = new Date();

    if (capacity !== null) {
      const heldCount = await countHeldSpots(eventId, tierId, now, tx);
      if (heldCount >= capacity) {
        // The unique index only covers active (non-cancelled) rows, so a
        // user who previously cancelled gets a brand-new row here — the
        // cancelled one is left in place as a record of the withdrawal. A
        // genuine conflict (already actively registered) throws rather than
        // failing silently, surfacing as a visible error to report back.
        const row = await insertRegistration(tx, {
          eventId,
          tierId,
          userId,
          status: "waitlisted",
          additionalInfo,
        });
        // A priced tier's waitlist needs a card on file to charge on
        // promotion (#156/#158) — the caller is responsible for actually
        // starting that card setup (startWaitlistCardSetup), since this
        // function's transaction has no business making a Stripe call.
        return {
          status: "waitlisted" as const,
          registrationId: row.id,
          requiresCard: price !== null && price > 0,
        };
      }
    }

    if (price !== null && price > 0) {
      const expiresAt = new Date(
        now.getTime() + CHECKOUT_HOLD_MINUTES * 60_000,
      );
      const row = await insertRegistration(tx, {
        eventId,
        tierId,
        userId,
        status: "awaiting_payment",
        expiresAt,
        additionalInfo,
      });
      const series = seriesId ? await findSeriesById(tx, seriesId) : null;
      const eventTitle = effectiveEventInfoFromEvent(event, series).title;
      return {
        status: "awaiting_payment" as const,
        registrationId: row.id,
        eventTitle,
      };
    }

    await insertRegistration(tx, {
      eventId,
      tierId,
      userId,
      status: "confirmed",
      additionalInfo,
    });

    return { ok: true as const };
  });

  if (claimResult.status !== "awaiting_payment") {
    return claimResult;
  }

  // Deliberately outside the transaction above — a Stripe network call has
  // no business holding a DB transaction open. Imported dynamically (rather
  // than at module load) so importing this file for its other exports
  // doesn't drag in ~/lib/env's full validation — see stripe.server.ts.
  const { getStripeClient } = await import("~/lib/stripe.server");
  try {
    const paymentIntent = await getStripeClient().paymentIntents.create({
      amount: price!,
      currency: "usd",
      statement_descriptor_suffix: claimResult.eventTitle
        ? eventTitleStatementDescriptorSuffix(claimResult.eventTitle)
        : undefined,
      metadata: {
        registrationId: String(claimResult.registrationId),
        eventId: String(eventId),
        tierId: String(tierId),
      },
    });
    await insertPayment(dbOrTx, {
      registrationId: claimResult.registrationId,
      stripePaymentIntentId: paymentIntent.id,
      amount: price!,
      currency: "usd",
      status: "pending",
    });
    return {
      status: "awaiting_payment",
      registrationId: claimResult.registrationId,
      clientSecret: paymentIntent.client_secret!,
    };
  } catch {
    // Never leave an awaiting_payment row with no matching PaymentIntent.
    await updateRegistration(dbOrTx, claimResult.registrationId, {
      status: "cancelled",
    });
    return { error: "Could not start payment — please try again" };
  }
}

/**
 * Updates the answers on an already-active (confirmed/waitlisted)
 * registration to that tier's database-driven registrationTierFields
 * (#174) — the RSVP equivalent of editing a pending application's answers
 * (tierApplicationAction's `existing` branch). Restricted to those two
 * statuses since they're the only ones RsvpButton's "edit or cancel" dialog
 * covers — an `awaiting_payment` hold or a cancelled row has nothing
 * sensible to edit.
 */
export async function updateRsvpAnswers(
  registrationId: number,
  ability: AppAbility,
  answers: Record<string, string | null>,
  dbOrTx: DbOrTx = db,
): Promise<{ ok: true } | { error: string }> {
  const reg = await findRegistrationById(dbOrTx, registrationId);
  if (!reg) return { error: "Registration not found" };
  if (!ability.canOne("update", "Registration", reg)) {
    return { error: "Not authorized" };
  }
  if (reg.status !== "confirmed" && reg.status !== "waitlisted") {
    return { error: "This registration can't be edited" };
  }

  await updateRegistration(dbOrTx, registrationId, {
    additionalInfo: registrationAdditionalInfoSchema.parse({ answers }),
  });

  return { ok: true };
}

export async function cancelRsvp(
  registrationId: number,
  ability: AppAbility,
  dbOrTx: DbOrTx = db,
): Promise<
  | {
      ok: true;
      previousStatus: "confirmed" | "waitlisted";
      promotions: PromotionResult[];
    }
  | { error: string }
> {
  const cancelled = await dbOrTx.transaction(
    async (
      tx,
    ): Promise<
      | { error: string }
      | {
          ok: true;
          previousStatus: "confirmed" | "waitlisted";
          freed: { eventId: number; tierId: number } | null;
        }
    > => {
      const reg = await findRegistrationById(tx, registrationId);
      if (!reg) return { error: "Registration not found" };
      if (!ability.canOne("delete", "Registration", reg)) {
        return { error: "Not authorized" };
      }

      const previousStatus: "confirmed" | "waitlisted" =
        reg.status === "waitlisted" ? "waitlisted" : "confirmed";

      await updateRegistration(tx, registrationId, { status: "cancelled" });

      // Only a cancelled *confirmed* spot frees up a place for someone else —
      // a waitlisted person cancelling doesn't change the confirmed count.
      if (reg.status !== "confirmed") {
        return { ok: true, previousStatus, freed: null };
      }

      // Imported dynamically — see createAttendeeRsvp's comment on why this
      // file avoids a static ~/lib/stripe.server import. refundRegistrationPayment
      // only constructs a Stripe client if there's a payment to refund, so a
      // free-tier cancellation never does.
      const { getStripeClient } = await import("~/lib/stripe.server");
      await refundRegistrationPayment(registrationId, tx, getStripeClient);

      return {
        ok: true,
        previousStatus,
        freed: { eventId: reg.eventId, tierId: reg.tierId },
      };
    },
  );
  if ("error" in cancelled) return cancelled;

  // After the cancellation has committed, so the reconciliation sees the
  // freed spot and its Stripe calls don't run inside this transaction.
  return {
    ok: true,
    previousStatus: cancelled.previousStatus,
    promotions: cancelled.freed
      ? await reconcileFreedSpot(cancelled.freed, dbOrTx)
      : [],
  };
}

/**
 * Fills whatever room a released spot opened up from its tier's waitlist.
 * Imports the Stripe client dynamically for the same reason the other
 * functions in this file do.
 */
async function reconcileFreedSpot(
  freed: { eventId: number; tierId: number },
  dbOrTx: DbOrTx,
): Promise<PromotionResult[]> {
  const { getStripeClient } = await import("~/lib/stripe.server");
  return reconcileWaitlist(
    freed.eventId,
    freed.tierId,
    getStripeClient,
    dbOrTx,
  );
}

/**
 * Cancels an in-progress checkout: the user closed the payment dialog before
 * completing it. Idempotent — a no-op (not an error) if the webhook already
 * resolved the registration by the time this runs. Never cancels a payment
 * that actually succeeded: only touches the registration if it's still
 * `awaiting_payment`, and swallows Stripe's error for a PaymentIntent that's
 * already succeeded/canceled rather than treating it as a failure here.
 */
export async function cancelPendingPaymentRegistration(
  registrationId: number,
  ability: AppAbility,
  dbOrTx: DbOrTx = db,
): Promise<{ ok: true; promotions: PromotionResult[] } | { error: string }> {
  const reg = await findRegistrationById(dbOrTx, registrationId);
  if (!reg) return { error: "Registration not found" };
  if (!ability.canOne("delete", "Registration", reg)) {
    return { error: "Not authorized" };
  }
  if (reg.status !== "awaiting_payment") {
    return { ok: true, promotions: [] };
  }

  const payment = await findPaymentOfRegistration(dbOrTx, registrationId);
  if (payment?.stripePaymentIntentId) {
    try {
      const { getStripeClient } = await import("~/lib/stripe.server");
      await getStripeClient().paymentIntents.cancel(
        payment.stripePaymentIntentId,
      );
    } catch {
      // Already succeeded/canceled, or some other Stripe-side state — the
      // guarded update below is what actually decides this registration's
      // fate, not this call succeeding.
    }
  }

  const cancelled = await updateRegistrationInStatus(
    dbOrTx,
    registrationId,
    "awaiting_payment",
    { status: "cancelled" },
  );

  // Guarded on the update actually taking effect — a no-op here (the
  // webhook already resolved this registration) frees nothing, so there is
  // nobody to promote.
  return {
    ok: true,
    promotions: cancelled
      ? await reconcileFreedSpot(
          { eventId: reg.eventId, tierId: reg.tierId },
          dbOrTx,
        )
      : [],
  };
}

/**
 * Cancels every active (confirmed/waitlisted/awaiting_payment) registration
 * for an event, for when the whole event is cancelled (manage.tsx's
 * "cancelEvent" action) rather than a single attendee's spot. Refunds any
 * captured payment per confirmed registration, same as `cancelRsvp`, and
 * cancels rather than refunds an outstanding `awaiting_payment` hold's
 * PaymentIntent (nothing was captured yet) — same as
 * `cancelPendingPaymentRegistration`. Deliberately skips
 * `reconcileWaitlist`: there's nobody to promote into an event that no longer
 * exists.
 */
export async function cancelAllRegistrationsForEvent(
  eventId: number,
  dbOrTx: DbOrTx = db,
): Promise<{ ok: true }> {
  const active = await listActiveRegistrationsOfEvent(dbOrTx, eventId);
  if (active.length === 0) return { ok: true };

  // Imported dynamically — see createAttendeeRsvp's comment on why this file
  // avoids a static ~/lib/stripe.server import. Guarded behind the
  // early-return above so an event with no active registrations never
  // constructs a Stripe client at all.
  const { getStripeClient } = await import("~/lib/stripe.server");

  for (const reg of active) {
    if (reg.status === "awaiting_payment") {
      const payment = await findPaymentOfRegistration(dbOrTx, reg.id);
      if (payment?.stripePaymentIntentId) {
        try {
          await getStripeClient().paymentIntents.cancel(
            payment.stripePaymentIntentId,
          );
        } catch {
          // Same as cancelPendingPaymentRegistration: already
          // succeeded/canceled on Stripe's side, or some other Stripe-side
          // state — the status update below is what decides this
          // registration's fate, not this call succeeding.
        }
      }
    } else {
      await refundRegistrationPayment(reg.id, dbOrTx, getStripeClient);
    }

    await updateRegistration(dbOrTx, reg.id, { status: "cancelled" });
  }

  return { ok: true };
}

export async function getRegistrationCounts(
  eventId: number,
  dbOrTx: DbOrTx = db,
): Promise<Record<number, { confirmed: number; waitlisted: number }>> {
  const rows = await listTierStatusesOfEvent(dbOrTx, eventId);

  const result: Record<number, { confirmed: number; waitlisted: number }> = {};
  for (const row of rows) {
    result[row.tierId] ??= { confirmed: 0, waitlisted: 0 };
    if (row.status === "confirmed") result[row.tierId].confirmed++;
    else if (row.status === "waitlisted") result[row.tierId].waitlisted++;
  }
  return result;
}

export type ConfirmedAttendee = {
  id: string;
  name: string;
  image: string | null;
  // Whether the attendee's /members/:userId page would load for the viewer
  // (see getLinkableProfileIds) — false means show them as plain text.
  profileLinkable: boolean;
};

export async function getConfirmedAttendees(
  eventId: number,
  tierId: number,
  viewerId: string,
  dbOrTx: DbOrTx = db,
): Promise<ConfirmedAttendee[]> {
  const rows = await listConfirmedWithUserName(dbOrTx, eventId, tierId);
  const linkable = await getLinkableProfileIds(
    rows.map((row) => row.user.id),
    viewerId,
    dbOrTx,
  );
  const photos = await getUserPhotoUrls(
    rows.map((row) => row.user.id),
    dbOrTx,
  );
  return rows.map(({ user }) => ({
    ...user,
    image: photos.get(user.id) ?? null,
    profileLinkable: linkable.has(user.id),
  }));
}

export type ConfirmedAttendeeUser = {
  userId: string;
  name: string;
  email: string;
};

/**
 * Every user confirmed for this event, across all tiers (RSVP and accepted
 * approval-tier applications alike — both land in `registrations` with
 * status "confirmed") — unlike {@link getConfirmedAttendees}, which is
 * scoped to one tier for the "Who's Coming" list. Used by
 * commentNotifications.server.ts to find who to notify about a new comment
 * as "someone attending this event".
 */
export async function getAllConfirmedAttendees(
  eventId: number,
  dbOrTx: DbOrTx = db,
): Promise<ConfirmedAttendeeUser[]> {
  const rows = await listConfirmedWithUserContact(dbOrTx, eventId);
  // One entry per person, even if they hold a confirmed registration in more
  // than one tier.
  return [
    ...new Map(
      rows.map(({ user: { id, name, email } }) => [
        id,
        { userId: id, name, email },
      ]),
    ).values(),
  ];
}

export type EventRegistrant = {
  id: number;
  userId: string;
  name: string;
  email: string;
  status: "confirmed" | "waitlisted";
  paymentStatus: PaymentStatus | null;
  /** The latest payment's id; null if there isn't one. */
  paymentId: number | null;
  /** How the latest payment arrived; null if there isn't one. */
  paymentMethod: PaymentMethod | null;
  /** The latest payment's amount in cents; null if there isn't one. */
  paymentAmount: number | null;
  /** The latest payment's Stripe PaymentIntent, if it went through Stripe. */
  stripePaymentIntentId: string | null;
  /** The organizer's notes on the registration. */
  notes: string | null;
  /** Answers to the tier's database-driven registrationTierFields (#174). */
  answers: AnswerDisplay[];
};

/**
 * Non-public registrant details (name + email) for a host/admin managing an
 * event — unlike {@link getConfirmedAttendees}, this includes email and the
 * waitlist so hosts can follow up with attendees directly.
 */
export async function getEventRegistrants(
  eventId: number,
  tierId: number,
  dbOrTx: DbOrTx = db,
): Promise<EventRegistrant[]> {
  const rows = await listRegistrantRows(dbOrTx, eventId, tierId);

  const fields = await getEventTierFields(eventId, tierId, dbOrTx);

  return rows.map(
    ({
      additionalInfo,
      user: { name, email },
      payments: [latest],
      ...row
    }) => ({
      ...row,
      name,
      email,
      paymentStatus: latest?.status ?? null,
      paymentId: latest?.id ?? null,
      paymentMethod: latest?.method ?? null,
      stripePaymentIntentId: latest?.stripePaymentIntentId ?? null,
      paymentAmount: latest?.amount ?? null,
      answers: answersForDisplay(
        fields,
        parseRegistrationAdditionalInfo(additionalInfo).answers,
      ),
    }),
  ) as EventRegistrant[];
}

export async function getUserRegistrations(
  eventId: number,
  userId: string,
  dbOrTx: DbOrTx = db,
): Promise<(typeof registrations.$inferSelect)[]> {
  return listRegistrationsOfUserForEvent(dbOrTx, eventId, userId);
}

export async function getUserPendingRequest(
  eventId: number,
  tierId: number,
  userId: string,
  dbOrTx: DbOrTx = db,
): Promise<typeof registrationRequests.$inferSelect | null> {
  return (await findPendingRequest(dbOrTx, eventId, tierId, userId)) ?? null;
}

export async function withdrawRequest(
  requestId: number,
  ability: AppAbility,
  dbOrTx: DbOrTx = db,
): Promise<{ ok: true } | { error: string }> {
  const req = await findRequestById(dbOrTx, requestId);
  if (!req) return { error: "Application not found" };
  if (!ability.canOne("delete", "RegistrationRequest", req)) {
    return { error: "Not authorized" };
  }
  if (req.status !== "pending") {
    return { error: "This application can no longer be withdrawn" };
  }

  await updateRequest(dbOrTx, requestId, { status: "withdrawn" });

  return { ok: true };
}

export type UserEventRegistration = {
  registrationId: number;
  eventId: number;
  title: string;
  date: string;
  startTime: string;
  startsAt: Date;
  endsAt: Date;
  tierName: string;
  status: (typeof registrations.$inferSelect)["status"];
  eventStatus: "scheduled" | "cancelled" | "rescheduled";
  categoryName: string | null;
  categorySlug: string | null;
  categoryColor: string | null;
  imageUrl: string | null;
};

/**
 * The inverse of {@link getUserRegistrations} — every registration for one
 * user across all events, for the "My Events" list (#50/#51). Title
 * resolution goes through `effectiveEventInfoFromEvent` so series-backed
 * events read the same title they do everywhere else in the app.
 */
export async function getUserRegistrationsWithEvents(
  userId: string,
  dbOrTx: DbOrTx = db,
): Promise<UserEventRegistration[]> {
  const rows = await listRegistrationsOfUserWithEvents(dbOrTx, userId);

  const banners = await getBannerUrls(
    rows.map(({ event }) => event),
    "card",
    dbOrTx,
  );

  return rows.map(
    ({
      registrationId,
      status,
      event,
      eventSeries,
      tierName,
      categoryName,
      categorySlug,
      categoryColor,
    }) => {
      const effective = effectiveEventInfoFromEvent(event, eventSeries);
      const schedule = eventLocalSchedule(event);
      return {
        registrationId,
        eventId: event.id,
        title: effective.title ?? "Event",
        date: schedule.date,
        startTime: schedule.startTime,
        startsAt: event.startsAt,
        endsAt: event.endsAt,
        tierName,
        status,
        eventStatus: event.status,
        categoryName,
        categorySlug,
        categoryColor,
        imageUrl: banners.get(event.id) ?? null,
      };
    },
  );
}

export type UserCalendarEvent = {
  registrationId: number;
  eventId: number;
  title: string;
  startsAt: Date;
  endsAt: Date;
  location: LocationValue;
  /**
   * The event's join details, or null unless this registration is confirmed
   * (#387) — a waitlisted or unpaid spot doesn't get the link.
   */
  onlineDetails: OnlineDetails | null;
};

/**
 * Every *active* (confirmed/waitlisted) registration for one user, shaped
 * for building an aggregate .ics feed (#52) rather than for display — raw
 * `endTime`/`location` instead of the formatted strings/badges
 * {@link getUserRegistrationsWithEvents} returns. Cancelled registrations
 * are excluded — there's nothing on a member's calendar to keep once an
 * RSVP is withdrawn.
 */
export async function getUserCalendarEvents(
  userId: string,
  dbOrTx: DbOrTx = db,
): Promise<UserCalendarEvent[]> {
  const rows = await listActiveRegistrationsOfUserWithEvents(dbOrTx, userId);

  return rows.map(({ registrationId, status, event, eventSeries }) => {
    const effective = effectiveEventInfoFromEvent(event, eventSeries);
    return {
      registrationId,
      eventId: event.id,
      title: effective.title ?? "Event",
      startsAt: event.startsAt!,
      endsAt: event.endsAt!,
      location: (effective.location ?? null) as LocationValue,
      onlineDetails:
        status === "confirmed" ? onlineDetailsFromEffective(effective) : null,
    };
  });
}

export type UserEventRequest = {
  requestId: number;
  eventId: number;
  title: string;
  date: string;
  startTime: string;
  startsAt: Date;
  endsAt: Date;
  tierName: string;
  eventStatus: "scheduled" | "cancelled" | "rescheduled";
  categoryName: string | null;
  categorySlug: string | null;
  categoryColor: string | null;
  imageUrl: string | null;
};

/**
 * Every *pending* request for one user across all events, for the "My
 * Events" list. Deliberately excludes accepted/rejected/withdrawn requests
 * — an accepted request always has a matching row returned by
 * {@link getUserRegistrationsWithEvents} (see `addPerformerToRoster`), so
 * including it here too would show the same event twice, and
 * rejected/withdrawn requests have no further action to take (see the
 * design doc, docs/my-events-view-design.md).
 */
export async function getUserPendingRequestsWithEvents(
  userId: string,
  dbOrTx: DbOrTx = db,
): Promise<UserEventRequest[]> {
  const rows = await listPendingRequestsOfUserWithEvents(dbOrTx, userId);

  const banners = await getBannerUrls(
    rows.map(({ event }) => event),
    "card",
    dbOrTx,
  );

  return rows.map(
    ({
      requestId,
      event,
      eventSeries,
      tierName,
      categoryName,
      categorySlug,
      categoryColor,
    }) => {
      const effective = effectiveEventInfoFromEvent(event, eventSeries);
      const schedule = eventLocalSchedule(event);
      return {
        requestId,
        eventId: event.id,
        title: effective.title ?? "Event",
        date: schedule.date,
        startTime: schedule.startTime,
        startsAt: event.startsAt,
        endsAt: event.endsAt,
        tierName,
        eventStatus: event.status,
        categoryName,
        categorySlug,
        categoryColor,
        imageUrl: banners.get(event.id) ?? null,
      };
    },
  );
}
