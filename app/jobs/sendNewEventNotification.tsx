import { getBannerUrls } from "~/lib/events/banners.server";
import { effectiveEventInfoFromEvent } from "~/lib/events/effectiveEventInfo";
import { eventDateTime } from "~/lib/events/emails.server";
import { createExcerpt, truncateWords } from "~/lib/excerpt";
import type { LocationValue } from "~/lib/events/location";
import { sendTemplatedMail } from "~/emails/send";
import { NewEventAnnouncement } from "~/emails/templates/NewEventAnnouncement.server";
import type { NewEventNotificationMessage } from "~/lib/events/eventAnnouncement";
import { NOTIFICATION_TYPES, type NotificationType } from "~/lib/notifications";
import { defineJob, type JobContext } from "./defineJob";
import { findSeriesById } from "~/lib/repositories/eventSeries.server";
import { findEventById } from "~/lib/repositories/events.server";
import { listHostsOfEvent } from "~/lib/repositories/eventHosts.server";
import { findOverride } from "~/lib/repositories/notificationOverrides.server";
import { findUserById } from "~/lib/repositories/user.server";

const NEW_EVENT_NOTIFICATION_TYPE: NotificationType = "newEvent";

// Same fallback-to-defaultEnabled rule as ~/lib/notifications.server's
// isNotificationEnabled, reimplemented here so this job stays a plain,
// directly-testable function with no other app-module dependencies beyond
// its JobContext.
async function wantsNewEventEmail(
  db: JobContext["db"],
  userId: string,
): Promise<boolean> {
  const override = await findOverride(db, userId, NEW_EVENT_NOTIFICATION_TYPE);
  return override
    ? override.enabled
    : NOTIFICATION_TYPES[NEW_EVENT_NOTIFICATION_TYPE].defaultEnabled;
}

/** Sends exactly one "a new event was posted" email per member (#66). */
export const sendNewEventNotificationJob =
  defineJob<NewEventNotificationMessage>({
    name: "sendNewEventNotification",
    async handler(message, { db, mailTransport }) {
      const [event, recipient] = await Promise.all([
        findEventById(db, message.eventId),
        findUserById(db, message.userId),
      ]);
      // The event or the member may have been deleted between enqueue and
      // send — nothing to do, and not a failure worth retrying.
      if (!event || !recipient) return;

      // Re-checked at send time, not just at fan-out time: a message can sit
      // on the queue for a while (a large fan-out, a visibility-timeout
      // retry, a DLQ redrive), and an opt-in-only channel is exactly the one
      // whose preference we can't afford to honor only as of when the
      // announcement was triggered. Same for the event itself going
      // non-public or cancelled in the meantime — a non-public event 404s
      // for everyone who can't manage it, so the email's "View event" link
      // would be broken for every recipient.
      if (!event.isPublic || event.status === "cancelled") return;
      if (!(await wantsNewEventEmail(db, recipient.id))) return;

      const [series, hosts, banners] = await Promise.all([
        event.seriesId ? findSeriesById(db, event.seriesId) : null,
        // Event-level hosts only, same as events/detail.tsx's own display —
        // not ~/lib/events/hosts.server's getEventHosts.
        listHostsOfEvent(db, event.id),
        // A JPEG: WebP and AVIF are a poor fit for an email client.
        getBannerUrls([event], "email", db),
      ]);

      const effective = effectiveEventInfoFromEvent(event, series ?? null);
      const eventTitle = effective.title ?? "Event";
      const dateStr = eventDateTime(event);
      const location = effective.location as LocationValue;
      const descriptionExcerpt = effective.description
        ? truncateWords(createExcerpt(effective.description), 30)
        : null;
      const subject = `New event: ${eventTitle}`;

      await sendTemplatedMail({
        transport: mailTransport,
        to: recipient.email,
        subject,
        element: (
          <NewEventAnnouncement
            memberName={recipient.name}
            eventTitle={eventTitle}
            dateStr={dateStr}
            locationName={location?.properties.name ?? null}
            hostNames={hosts.map((host) => host.user.name)}
            descriptionExcerpt={descriptionExcerpt}
            imageUrl={banners.get(event.id) ?? null}
            ctaUrl={`https://www.songwritersinseattle.com/events/${event.id}`}
          />
        ),
      });
    },
  });
