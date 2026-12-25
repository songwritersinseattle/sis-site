import type { NotificationType } from "~/lib/notifications";
import type { AnnounceEventTriggerMessage } from "~/lib/events/eventAnnouncement";
import { processClaimed } from "~/lib/workClaims.server";
import { defineJob } from "./defineJob";
import { sendNewEventNotificationJob } from "./sendNewEventNotification";
import { findEventById } from "~/lib/repositories/events.server";
import { listUserIdsOptedIn } from "~/lib/repositories/notificationOverrides.server";

const NEW_EVENT_NOTIFICATION_TYPE: NotificationType = "newEvent";

/**
 * How long a member's claim holds before a later run may take it over, if the
 * run that made it died before enqueueing that member's email. It has to
 * outlast this job's own timeout (a run still going mustn't be overtaken) and
 * run out before the queue redelivers the trigger, which is the shared queue's
 * 6-minute visibilityTimeout in sst.config.ts, so the redelivered run picks
 * up what a dead one left. Three minutes sits between the two.
 */
const CLAIM_LEASE_MS = 3 * 60 * 1000;

/** Emails enqueued at once, so a large membership fits in the job's timeout. */
const FAN_OUT_CONCURRENCY = 25;

/**
 * Triggered by a host/admin clicking "Announce this event"
 * (events/manage.tsx's announceEvent action enqueues one small {eventId}
 * job) rather than a periodic sweep — matches Meetup's manual-announce
 * workflow. Determines the current newEvent-opted-in membership and fans
 * out one sendNewEventNotificationJob per member.
 *
 * Each member's enqueue is claimed on its own (a `work_claims` row keyed by
 * event and member, see ~/lib/workClaims.server), so a redelivery after a
 * failure, or a run that died partway, enqueues only the members not yet
 * done, and two overlapping runs can't both enqueue the same member. The
 * email job itself can still repeat one only if a run dies between enqueueing
 * a member and recording it, which is the at-least-once the lease means.
 * Everything claimed and completed is the "already fanned out" state, so a
 * redelivery after a full run finds nothing left to do.
 */
export const announceEventJob = defineJob<AnnounceEventTriggerMessage>({
  name: "announceEvent",
  async handler({ eventId }, { db }) {
    const event = await findEventById(db, eventId);
    if (!event) return;

    // banned backs the admin bulk-deactivate feature, and is nullable (no
    // backfill when better-auth added it), so a plain `!= true` would drop
    // every never-banned member on the NULL comparison. This is the first
    // notification that goes out site-wide rather than to an event's own
    // hosts/attendees, so it's the first one that has to exclude them.
    const members = await listUserIdsOptedIn(db, NEW_EVENT_NOTIFICATION_TYPE);

    await processClaimed({
      scope: "announce-event",
      items: members,
      keyOf: (member) => `new-event-announcement:${eventId}:${member.id}`,
      act: (member) =>
        sendNewEventNotificationJob.perform({ eventId, userId: member.id }),
      now: new Date(),
      leaseMs: CLAIM_LEASE_MS,
      concurrency: FAN_OUT_CONCURRENCY,
      failureMessage: (count) =>
        `Couldn't enqueue the announcement of event ${eventId} for ${count} member(s)`,
    });
  },
});
