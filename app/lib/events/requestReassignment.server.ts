import { eventLocalSchedule } from "~/lib/events/eventTime";
import { isUpcoming } from "~/lib/events/eventClock";
import { db, type DbOrTx } from "~/lib/db";
import {
  capacityKey,
  getConfirmedCounts,
  getEffectiveCapacities,
} from "~/lib/events/capacity.server";
import { loadEvent } from "~/lib/events/loadEvent.server";
import { parseRegistrationAdditionalInfo } from "~/lib/events/registrationInfo";
import {
  findRequestById,
  updateRequest,
} from "~/lib/repositories/registrationRequests.server";
import {
  findEventById,
  listEventsOfSeries,
} from "~/lib/repositories/events.server";

export type ReassignmentTarget = {
  eventId: number;
  originalDate: string;
  date: string;
  isFull: boolean;
};

/**
 * Candidate events a pending application against a series-backed event
 * could move to (#271) — every other upcoming, non-cancelled, already
 * materialized event in the request's series. Deliberately excludes any
 * not-yet-materialized rrule occurrence: a host reassigning to one they'd
 * have to create first is more confusing than useful, so reassignment only
 * ever targets a real `events` row. `null` means this request's event isn't
 * part of a series at all, so there's nothing to reassign it to.
 *
 * `isFull` mirrors the same effective-capacity check events/manage.tsx uses
 * to disable Approve, applied to the request's own tier at each candidate
 * event — a host picking a date can see up front that they won't be able to
 * approve into it without first freeing up a slot.
 */
export async function getReassignmentTargets(
  requestId: number,
  dbOrTx: DbOrTx = db,
): Promise<ReassignmentTarget[] | null> {
  const req = await findRequestById(dbOrTx, requestId);
  if (!req) throw new Response("Request not found", { status: 404 });

  const loaded = await loadEvent(req.eventId, dbOrTx);
  if (!loaded) throw new Response("Event not found", { status: 404 });
  if (!loaded.series) return null;

  const now = new Date();
  const candidates = await listEventsOfSeries(dbOrTx, loaded.series.id);
  const targets = candidates.filter(
    (event) =>
      event.id !== loaded.event.id &&
      event.status !== "cancelled" &&
      isUpcoming(event, now),
  );
  if (targets.length === 0) return [];

  const [capacities, counts] = await Promise.all([
    getEffectiveCapacities(
      targets.map((event) => ({
        eventId: event.id,
        seriesId: loaded.series!.id,
        tierId: req.tierId,
      })),
      dbOrTx,
    ),
    getConfirmedCounts(
      targets.map((event) => event.id),
      [req.tierId],
      dbOrTx,
    ),
  ]);

  return targets
    .map((event) => {
      const key = capacityKey(event.id, req.tierId);
      const max = capacities.get(key) ?? null;
      const count = counts.get(key) ?? 0;
      return {
        eventId: event.id,
        originalDate: event.originalDate,
        date: eventLocalSchedule(event).date,
        isFull: max !== null && count >= max,
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Moves a pending application to a different, already-materialized event in
 * the same series (#271) — an applicant asking to switch dates shouldn't
 * have to withdraw and reapply. `targetEventId` must be one of
 * getReassignmentTargets' own results; a stale or crafted id that isn't
 * part of this request's series 404s rather than silently no-op'ing.
 *
 * No capacity/tier-availability check here: an approval-required tier's
 * capacity is only ever enforced at Approve time (see isFull/
 * ApplicationDetailDialog), same as it is for a brand-new application
 * against a full date — moving a pending request just relocates that same
 * not-yet-decided state. getReassignmentTargets flags a full target so a
 * host can see this coming, but doesn't block picking it.
 */
export async function reassignRegistrationRequest(
  requestId: number,
  targetEventId: number,
  dbOrTx: DbOrTx = db,
): Promise<{ ok: true } | { error: string }> {
  const req = await findRequestById(dbOrTx, requestId);
  if (!req) throw new Response("Request not found", { status: 404 });

  if (req.status !== "pending") {
    return { error: "Only pending applications can be reassigned." };
  }

  const loaded = await loadEvent(req.eventId, dbOrTx);
  if (!loaded) throw new Response("Event not found", { status: 404 });
  if (!loaded.series) {
    return { error: "This application isn't part of a series." };
  }

  if (targetEventId === loaded.event.id) {
    return { error: "That's already this application's date." };
  }

  const targetEvent = await findEventById(dbOrTx, targetEventId);
  if (!targetEvent || targetEvent.seriesId !== loaded.series.id) {
    throw new Response("Target event not found", { status: 404 });
  }

  const info = parseRegistrationAdditionalInfo(req.additionalInfo);
  await updateRequest(dbOrTx, requestId, {
    eventId: targetEvent.id,
    additionalInfo: { ...info, preferredDate: targetEvent.originalDate },
  });

  return { ok: true };
}
