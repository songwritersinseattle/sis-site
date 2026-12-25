import type { AppAbility } from "~/lib/abilities";
import { db, type DbOrTx } from "~/lib/db";
import {
  acceptPerformerRequest,
  rejectPerformerRequest,
  withdrawConfirmedRegistration,
} from "~/lib/events/roster.server";
import { loadEvent } from "~/lib/events/loadEvent.server";
import { getEventTierFields } from "~/lib/events/tiers.server";
import {
  parseRegistrationAdditionalInfo,
  resolveApplicantIdentity,
} from "~/lib/events/registrationInfo";
import {
  notifyEventReviewers,
  sendHostApplicationDecidedNotification,
  sendApplicationWithdrawalConfirmation,
  sendHostApplicationWithdrawnNotification,
} from "~/lib/events/emails.server";
import { findRequestById } from "~/lib/repositories/registrationRequests.server";
import { findRegistrationById } from "~/lib/repositories/registrations.server";
import { findTierById } from "~/lib/repositories/registrationTiers.server";

/**
 * Notifies whoever can currently review this event's applications (#186 —
 * not just its hosts, since #181 can restrict or extend that beyond plain
 * hosting) that a pending application was approved or rejected (#175) —
 * kept out of roster.server.ts the same way rsvpNotifications.server.ts is
 * kept out of rsvp.server.ts: that module is a plain data layer imported by
 * read-only call sites
 * that have no business pulling in emails.server.ts's env-validated mail
 * transport.
 */
async function notifyApplicationDecided(
  requestId: number,
  decision: "accepted" | "rejected",
  dbOrTx: DbOrTx,
): Promise<void> {
  const req = await findRequestById(dbOrTx, requestId);
  if (!req) return;

  const [loaded, tier] = await Promise.all([
    loadEvent(req.eventId, dbOrTx),
    findTierById(dbOrTx, req.tierId),
  ]);
  if (!loaded || !tier) return;

  const fields = await getEventTierFields(req.eventId, req.tierId, dbOrTx);
  const { answers } = parseRegistrationAdditionalInfo(req.additionalInfo);
  const { name, email } = resolveApplicantIdentity(fields, answers);

  await notifyEventReviewers(req.eventId, "hostApplicationDecided", (host) =>
    sendHostApplicationDecidedNotification(
      host,
      { name, email },
      tier.name,
      loaded.event,
      loaded.series ?? null,
      decision,
    ),
  ).catch(console.error);
}

export async function acceptPerformerRequestAndNotify(
  requestId: number,
  dbOrTx: DbOrTx = db,
): Promise<{ ok: true } | { error: string }> {
  const result = await acceptPerformerRequest(requestId, dbOrTx);
  if ("error" in result) return result;
  await notifyApplicationDecided(requestId, "accepted", dbOrTx);
  return result;
}

export async function rejectPerformerRequestAndNotify(
  requestId: number,
  dbOrTx: DbOrTx = db,
): Promise<{ ok: true }> {
  const result = await rejectPerformerRequest(requestId, dbOrTx);
  await notifyApplicationDecided(requestId, "rejected", dbOrTx);
  return result;
}

/**
 * Same audience/opt-out shape as notifyApplicationDecided, for a performer
 * withdrawing after being accepted (#199). The host-facing email uses the
 * original application's resolved identity (e.g. an artist name distinct
 * from the account name), same as sendHostApplicationSubmitted/Decided —
 * the member-facing confirmation instead goes to the logged-in account
 * that owns the registration, since that's who initiated the withdrawal.
 */
async function notifyApplicationWithdrawn(
  registrationId: number,
  currentUser: { name: string; email: string },
  dbOrTx: DbOrTx,
): Promise<void> {
  const reg = await findRegistrationById(dbOrTx, registrationId);
  if (!reg) return;

  const [loaded, tier] = await Promise.all([
    loadEvent(reg.eventId, dbOrTx),
    findTierById(dbOrTx, reg.tierId),
  ]);
  if (!loaded || !tier) return;

  await sendApplicationWithdrawalConfirmation(
    currentUser,
    tier.name,
    loaded.event,
    loaded.series ?? null,
  ).catch(console.error);

  let applicant: { name: string; email: string } = currentUser;
  if (reg.requestId != null) {
    const req = await findRequestById(dbOrTx, reg.requestId);
    if (req) {
      const fields = await getEventTierFields(reg.eventId, reg.tierId, dbOrTx);
      const { answers } = parseRegistrationAdditionalInfo(req.additionalInfo);
      applicant = resolveApplicantIdentity(fields, answers);
    }
  }

  await notifyEventReviewers(reg.eventId, "hostApplicationWithdrawn", (host) =>
    sendHostApplicationWithdrawnNotification(
      host,
      applicant,
      tier.name,
      loaded.event,
      loaded.series ?? null,
    ),
  ).catch(console.error);
}

export async function withdrawConfirmedRegistrationAndNotify(
  registrationId: number,
  currentUser: { id: string; name: string; email: string },
  ability: AppAbility,
  dbOrTx: DbOrTx = db,
): Promise<{ ok: true } | { error: string }> {
  const result = await withdrawConfirmedRegistration(
    registrationId,
    ability,
    dbOrTx,
  );
  if ("error" in result) return result;
  await notifyApplicationWithdrawn(registrationId, currentUser, dbOrTx);
  return result;
}
