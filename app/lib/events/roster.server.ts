import type { AppAbility } from "~/lib/abilities";
import Stripe from "stripe";
import { getUserPhotoUrls } from "~/lib/userPhotos.server";
import { db, type DbOrTx } from "~/lib/db";
import { computeDiscountAmount } from "~/lib/events/coupons.server";
import type { RosterEntryDisplay } from "~/lib/events/display";
import { effectiveEventInfoFromEvent } from "~/lib/events/effectiveEventInfo";
import { refundRegistrationPayment } from "~/lib/events/payments.server";
import { eventTitleStatementDescriptorSuffix } from "~/lib/events/statementDescriptor";
import {
  answersForDisplay,
  parseRegistrationAdditionalInfo,
  registrationAdditionalInfoSchema,
  resolveApplicantIdentity,
} from "./registrationInfo";
import { capacityKey, getEffectiveTierCapacity } from "./capacity.server";
import { getEffectiveTierPrice } from "./pricing.server";
import { getEventTierFieldsForPairs } from "./tiers.server";
import { getLinkableProfileIds } from "~/lib/users.server";
import {
  findRequestById,
  insertRequest,
  updateRequest,
} from "~/lib/repositories/registrationRequests.server";
import { findSeriesById } from "~/lib/repositories/eventSeries.server";
import { findEventById } from "~/lib/repositories/events.server";
import {
  countConfirmed,
  deleteRegistration,
  deleteRegistrationsOfRequest,
  findActiveRegistration,
  findRegistrationById,
  insertRegistration,
  listRegistrationUserIds,
  listRosterRows,
  updateRegistration,
} from "~/lib/repositories/registrations.server";
import { findCouponById } from "~/lib/repositories/coupons.server";
import {
  findPaymentOfRegistration,
  insertPayment,
} from "~/lib/repositories/payments.server";
import { findUserById } from "~/lib/repositories/user.server";

/**
 * Confirmed roster entries for the given events and tier, joined to their
 * originating requests for artist details, ordered by registration time,
 * grouped by eventId. The one implementation of the roster query shared by
 * the public event page, the admin event page, and the homepage API.
 */
export async function getEventRosters(
  eventIds: number[],
  tierId: number,
  dbOrTx: DbOrTx = db,
): Promise<Map<number, RosterEntryDisplay[]>> {
  if (eventIds.length === 0) return new Map();

  const [rows, fieldsByEvent] = await Promise.all([
    listRosterRows(dbOrTx, eventIds, tierId),
    getEventTierFieldsForPairs(
      eventIds.map((eventId) => ({ eventId, tierId })),
      dbOrTx,
    ),
  ]);

  const byEvent = new Map<number, RosterEntryDisplay[]>();
  for (const row of rows) {
    const fields = fieldsByEvent.get(capacityKey(row.eventId, tierId)) ?? [];
    const info = parseRegistrationAdditionalInfo(row.request?.additionalInfo);
    const { name, email, url } = resolveApplicantIdentity(fields, info.answers);
    const entry: RosterEntryDisplay = {
      id: row.id,
      requestId: row.requestId,
      name,
      email,
      url,
      answers: answersForDisplay(fields, info.answers),
      notes: row.notes,
      paymentStatus: row.payments[0]?.status ?? null,
    };
    const list = byEvent.get(row.eventId) ?? [];
    list.push(entry);
    byEvent.set(row.eventId, list);
  }
  return byEvent;
}

export type RosterProfile = { userId: string; image: string | null };

/**
 * Profile page + avatar for the given roster entries' registrations, but only
 * for entries whose member profile the viewer is allowed to see (a logged-out
 * viewer gets "public" profiles only — see getLinkableProfileIds). An entry
 * missing from the result has no viewable profile, so its avatar must not be
 * shown either. Keyed by registration id, same as RosterEntryDisplay.id.
 */
export async function getRosterProfiles(
  registrationIds: number[],
  viewerId: string | null,
  dbOrTx: DbOrTx = db,
): Promise<Map<number, RosterProfile>> {
  if (registrationIds.length === 0) return new Map();

  const rows = await listRegistrationUserIds(dbOrTx, registrationIds);
  const linkable = await getLinkableProfileIds(
    rows.map((r) => r.userId),
    viewerId,
    dbOrTx,
  );
  const visible = rows.filter((r) => linkable.has(r.userId));
  const photos = await getUserPhotoUrls(
    visible.map((r) => r.userId),
    dbOrTx,
  );
  return new Map(
    visible.map((r) => [
      r.registrationId,
      { userId: r.userId, image: photos.get(r.userId) ?? null },
    ]),
  );
}

/**
 * Attempts an off-session charge against the card an applicant saved at
 * apply time (#171, {@link startApplicationCardSetup}), for approving a
 * pending request to a priced, approval-required tier. Unlike the
 * waitlist's automatic FIFO promotion (waitlistReconciliation.server.ts), a
 * host manually chooses which of possibly several pending applications to
 * approve — so a declined charge here just reports back to the host as an
 * error, leaving the request pending, rather than needing any "who's
 * next" cascade: the host can simply approve a different applicant
 * instead. Only called by {@link addPerformerToRoster} once it's already
 * established the tier is priced.
 */
async function chargeApprovedRequest(
  eventId: number,
  tierId: number,
  requestId: number,
  applicantUserId: string,
  price: number,
  dbOrTx: DbOrTx,
): Promise<{ paymentIntentId: string; amount: number } | { error: string }> {
  const applicant = await findUserById(dbOrTx, applicantUserId);
  if (!applicant?.stripeCustomerId) {
    return {
      error:
        "No card on file for this application — ask the applicant to add one, or add them to the roster manually instead.",
    };
  }
  const req = await findRequestById(dbOrTx, requestId);
  if (!req?.stripePaymentMethodId) {
    return {
      error:
        "No card on file for this application — ask the applicant to add one, or add them to the roster manually instead.",
    };
  }

  const event = await findEventById(dbOrTx, eventId);
  const series = event?.seriesId
    ? await findSeriesById(dbOrTx, event.seriesId)
    : null;
  const title = event ? effectiveEventInfoFromEvent(event, series).title : null;
  const statementDescriptorSuffix = title
    ? eventTitleStatementDescriptorSuffix(title)
    : undefined;

  const { getStripeClient } = await import("~/lib/stripe.server");
  let intent: Stripe.PaymentIntent;
  try {
    intent = await getStripeClient().paymentIntents.create(
      {
        amount: price,
        currency: "usd",
        customer: applicant.stripeCustomerId,
        payment_method: req.stripePaymentMethodId,
        off_session: true,
        confirm: true,
        statement_descriptor_suffix: statementDescriptorSuffix,
        metadata: {
          requestId: String(requestId),
          eventId: String(eventId),
          tierId: String(tierId),
        },
      },
      {
        // The charge happens before the roster write, so a host who retries
        // after a failure in between (a timeout, a full roster that has since
        // opened up) must not charge the card twice: the same key replays the
        // first charge. The card and amount are part of the key because Stripe
        // rejects a reused key with different parameters, and because an
        // applicant who fixes a declined card should get a fresh attempt.
        idempotencyKey: `roster-approval-${requestId}-${req.stripePaymentMethodId}-${price}`,
      },
    );
  } catch (err) {
    if (err instanceof Stripe.errors.StripeError && err.payment_intent) {
      intent = err.payment_intent;
    } else {
      return {
        error: "Could not charge the applicant's card — please try again",
      };
    }
  }

  if (intent.status !== "succeeded") {
    return {
      error:
        "The applicant's card was declined. Ask them to update their payment method, or approve a different applicant.",
    };
  }

  return { paymentIntentId: intent.id, amount: price };
}

export async function addPerformerToRoster(
  eventId: number,
  requestId: number,
  tierId: number,
  seriesId: number | null,
  dbOrTx: DbOrTx = db,
): Promise<{ ok: true } | { error: string }> {
  const req = await findRequestById(dbOrTx, requestId);
  if (!req) throw new Response("Request not found", { status: 404 });
  // Every registration belongs to a site account (#349), and an application
  // from before sign-in was required has none to approve onto.
  if (!req.userId) {
    return {
      error:
        "This application isn't linked to a site account, so it can't be approved. Reject it, or ask the applicant to apply again with an account.",
    };
  }
  const applicantId = req.userId;

  // A Stripe network call has no business holding a DB transaction open —
  // same reasoning as createAttendeeRsvp/waitlistReconciliation.server.ts.
  // Attempted before the capacity check below is finalized inside the
  // transaction, so a charge is never captured for a spot that's already
  // gone; a race where capacity fills in the moment between this charge
  // and that check is accepted as a rare edge case a host would need to
  // resolve by refunding manually, rather than adding compensating-refund
  // machinery for two hosts approving different applicants in the same
  // instant.
  const price = await getEffectiveTierPrice(eventId, tierId, seriesId, dbOrTx);

  let finalAmount = price;
  let discountAmount: number | null = null;
  if (price !== null && price > 0 && req.couponId != null) {
    // Not re-validated here (still active? within its redemption limit?) —
    // its slot was already consumed once, permanently, at apply time
    // (tierApplicationAction.server.ts), and per product decision the
    // discount is honored regardless of anything that's changed about the
    // coupon since. price itself is recomputed fresh just above (same as
    // the no-coupon path), so the discount is recomputed from it too,
    // rather than trusting a stale amount stored at apply time.
    const coupon = await findCouponById(dbOrTx, req.couponId);
    if (coupon) {
      discountAmount = computeDiscountAmount(price, coupon);
      finalAmount = price - discountAmount;
    }
  }

  let charge: { paymentIntentId: string; amount: number } | null = null;
  if (finalAmount !== null && finalAmount > 0) {
    const result = await chargeApprovedRequest(
      eventId,
      tierId,
      requestId,
      applicantId,
      finalAmount,
      dbOrTx,
    );
    if ("error" in result) return result;
    charge = result;
  }

  return dbOrTx.transaction(async (tx) => {
    const capacity = await getEffectiveTierCapacity(
      eventId,
      tierId,
      seriesId,
      tx,
    );

    if (capacity !== null) {
      const currentCount = await countConfirmed(tx, eventId, tierId);
      if (currentCount >= capacity) return { error: "Roster is full" };
    }

    // Fail loud: if this user is already actively registered for the tier,
    // the partial unique index throws rather than letting a double-approve
    // silently skip the roster write while still marking the request
    // accepted.
    const registration = await insertRegistration(tx, {
      eventId,
      tierId,
      userId: applicantId,
      requestId: req.id,
      status: "confirmed",
      couponId: req.couponId,
      discountAmount,
    });

    if (charge) {
      await insertPayment(tx, {
        registrationId: registration.id,
        stripePaymentIntentId: charge.paymentIntentId,
        amount: charge.amount,
        currency: "usd",
        status: "succeeded",
      });
    }

    await updateRequest(tx, requestId, { status: "accepted" });

    return { ok: true };
  });
}

export async function acceptPerformerRequest(
  requestId: number,
  dbOrTx: DbOrTx = db,
): Promise<{ ok: true } | { error: string }> {
  const req = await findRequestById(dbOrTx, requestId);
  if (!req) throw new Response("Request not found", { status: 404 });

  const event = await findEventById(dbOrTx, req.eventId);
  if (!event) throw new Response("Event not found", { status: 404 });

  return addPerformerToRoster(
    event.id,
    requestId,
    req.tierId,
    event.seriesId ?? null,
    dbOrTx,
  );
}

export async function rejectPerformerRequest(
  requestId: number,
  dbOrTx: DbOrTx = db,
): Promise<{ ok: true }> {
  return dbOrTx.transaction(async (tx) => {
    await deleteRegistrationsOfRequest(tx, requestId);
    await updateRequest(tx, requestId, { status: "rejected" });
    return { ok: true };
  });
}

export async function removeFromRoster(
  rosterEntryId: number,
  dbOrTx: DbOrTx = db,
): Promise<{ ok: true }> {
  return dbOrTx.transaction(async (tx) => {
    // A no-op for every roster entry today (a performer tier is never
    // priced in practice), but #126 wants this path covered too if that
    // ever changes.
    const hasPayment = await findPaymentOfRegistration(tx, rosterEntryId);

    let removed: { requestId: number | null } | undefined;
    if (hasPayment) {
      // payments.registrationId has no onDelete behavior — it's a
      // permanent record of what was charged/refunded, so it must outlive
      // the registration it references rather than being deleted (or
      // deleted along with it). Soft-cancel instead of hard-deleting, same
      // as cancelRsvp, whenever a payment exists.
      //
      // Imported dynamically rather than at module load — see
      // rsvp.server.ts's createAttendeeRsvp for why (this file has no
      // other reason to depend on ~/lib/env).
      const { getStripeClient } = await import("~/lib/stripe.server");
      await refundRegistrationPayment(rosterEntryId, tx, getStripeClient);
      removed = await updateRegistration(tx, rosterEntryId, {
        status: "cancelled",
      });
    } else {
      removed = await deleteRegistration(tx, rosterEntryId);
    }

    if (removed?.requestId != null) {
      await updateRequest(tx, removed.requestId, { status: "pending" });
    }
    return { ok: true };
  });
}

/**
 * A performer self-withdrawing after being accepted (#199) — distinct from
 * removeFromRoster (a host removing someone), which puts the underlying
 * request back to "pending" so the host can reconsider it. A self-withdraw
 * instead marks the request "withdrawn", same terminal state
 * withdrawRequest already uses for a still-pending application, so it can't
 * be re-accepted out from under the performer without them reapplying.
 */
export async function withdrawConfirmedRegistration(
  registrationId: number,
  ability: AppAbility,
  dbOrTx: DbOrTx = db,
): Promise<{ ok: true } | { error: string }> {
  return dbOrTx.transaction(async (tx) => {
    const reg = await findRegistrationById(tx, registrationId);
    if (!reg) return { error: "Registration not found" };
    if (!ability.canOne("delete", "Registration", reg)) {
      return { error: "Not authorized" };
    }
    if (reg.status !== "confirmed") {
      return { error: "This registration can no longer be withdrawn" };
    }

    // Imported dynamically — see rsvp.server.ts's createAttendeeRsvp for why
    // this file avoids a static ~/lib/stripe.server import.
    const { getStripeClient } = await import("~/lib/stripe.server");
    await refundRegistrationPayment(registrationId, tx, getStripeClient);

    await updateRegistration(tx, registrationId, { status: "cancelled" });

    if (reg.requestId != null) {
      await updateRequest(tx, reg.requestId, { status: "withdrawn" });
    }

    return { ok: true };
  });
}

/**
 * Adds an existing member straight to a tier's roster, skipping the apply
 * flow (e.g. a last-minute fill-in who never submitted an application).
 * Takes a userId, not just the answers: every registration is tied to a
 * site account, same as the apply and RSVP flows (#349).
 */
export async function addManualPerformer(
  eventId: number,
  tierId: number,
  userId: string,
  answers: Record<string, string | null>,
  notes: string | null,
  capacity: number | null,
  dbOrTx: DbOrTx = db,
): Promise<{ ok: true } | { error: string }> {
  return dbOrTx.transaction(async (tx) => {
    if (capacity !== null) {
      const currentCount = await countConfirmed(tx, eventId, tierId);
      if (currentCount >= capacity) return { error: "Roster is full" };
    }

    const member = await findUserById(tx, userId);
    if (!member) return { error: "That member account doesn't exist" };

    // registrations_active_unique would throw on a duplicate anyway; checked
    // up front so the host gets a readable message instead of a 500.
    const alreadyOnRoster = await findActiveRegistration(
      tx,
      eventId,
      tierId,
      userId,
    );
    if (alreadyOnRoster) {
      return { error: `${member.name} is already on this roster` };
    }

    const newRequest = await insertRequest(tx, {
      eventId,
      tierId,
      userId,
      status: "accepted",
      additionalInfo: registrationAdditionalInfoSchema.parse({ answers }),
    });

    await insertRegistration(tx, {
      eventId,
      tierId,
      userId,
      requestId: newRequest.id,
      status: "confirmed",
      notes,
    });
    return { ok: true };
  });
}
