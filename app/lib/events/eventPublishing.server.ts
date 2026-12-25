import { errors } from "~/lib/errors";
import { db, type DbOrTx } from "~/lib/db";
import { enqueueEventAnnouncement } from "~/lib/events/announceEvent.server";
import { processTracked, type WorkTracker } from "@ballast-js/jobs";
import {
  claimEventAnnouncement,
  updateEvent,
} from "~/lib/repositories/events.server";

export async function setEventVisibility(
  eventId: number,
  isPublic: boolean,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await updateEvent(dbOrTx, eventId, { isPublic });
}

export async function setEventRegistrationOpen(
  eventId: number,
  registrationOpen: boolean,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await updateEvent(dbOrTx, eventId, { registrationOpen });
}

/**
 * The WorkTracker (@ballast-js/jobs) for announcing events, whose
 * progress is the event's own `newEventAnnouncedAt`: claiming is the guarded
 * stamp (only the call that flips it from null gets the event), so two racing
 * clicks can't both queue an announcement; a successful announcement leaves
 * the stamp, which is also what the page shows ("Announced on ..."), so there
 * is nothing to complete; and a failed one releases it, so the host can retry.
 */
export function announcementTracker(
  candidates: { id: number }[],
  dbOrTx: DbOrTx,
): WorkTracker<{ id: number }> {
  return {
    exclusive: true,
    async claim(now) {
      const claimed: { id: number }[] = [];
      for (const event of candidates) {
        if (await claimEventAnnouncement(dbOrTx, event.id, now)) {
          claimed.push(event);
        }
      }
      return claimed;
    },
    release: async (event) => {
      await updateEvent(dbOrTx, event.id, { newEventAnnouncedAt: null });
    },
  };
}

/**
 * Announces an event to opted-in members. Matches Meetup's manual-announce
 * workflow, rather than an automatic sweep (#66): the tracker's claim is the
 * idempotency guard against a double-click, and a failed enqueue releases it.
 *
 * Returns `{ error }` for every expected failure, including a failed enqueue
 * (after releasing the claim so the host can retry).
 */
export async function announceEvent(
  event: { id: number; status: string; isPublic: boolean },
  dbOrTx: DbOrTx = db,
): Promise<{ ok: true } | { error: string }> {
  // Mirrors AnnounceEventSection's own conditions on the server.
  // manage-layout.tsx's middleware is satisfied by any event or series
  // host, not just an admin, so hiding the button client-side isn't a
  // gate: a POST against a draft or cancelled event would email every
  // opted-in member a "View event" link that 404s for all of them
  // (events/detail.tsx 404s non-public events for non-managers), and burn
  // newEventAnnouncedAt for good so it could never be announced once it
  // actually is published.
  if (event.status === "cancelled") {
    return { error: "This event has been cancelled and can't be announced" };
  }
  if (!event.isPublic) {
    return { error: "Make this event public before announcing it" };
  }

  try {
    const announced = await processTracked({
      tracker: announcementTracker([event], dbOrTx),
      act: (claimed) => enqueueEventAnnouncement(claimed.id),
      now: new Date(),
    });
    if (announced.length === 0) {
      return { error: "This event has already been announced" };
    }
  } catch (e) {
    // The claim was released by the tracker. An inline error rather than a
    // rethrow: rethrowing sends this to the ErrorBoundary, which replaces the
    // whole page with an error screen instead of showing the retryable message
    // next to the button. Reachable in any environment where
    // ANNOUNCE_EVENT_QUEUE_URL isn't set, local dev included.
    //
    // Reported explicitly because we're swallowing the error rather than
    // rethrowing it: entry.server.tsx's handleError only sees what actually
    // escapes the action, so without this the one failure mode that leaves
    // an event un-announced would show up nowhere but CloudWatch.
    const cause = e instanceof AggregateError ? e.errors[0] : e;
    errors.report(cause, {
      tags: { area: "announceEvent" },
      extra: { eventId: event.id },
    });
    console.error("Failed to enqueue event announcement", cause);
    return { error: "Couldn't queue the announcement — please try again." };
  }
  return { ok: true };
}
