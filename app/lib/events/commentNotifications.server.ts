import { db, type DbOrTx } from "~/lib/db";
import { eventComments } from "~/lib/db/schema";
import { getCommentThreadParticipants } from "~/lib/events/comments.server";
import { getEventHosts } from "~/lib/events/hosts.server";
import { getAllConfirmedAttendees } from "~/lib/events/rsvp.server";
import { loadEvent } from "~/lib/events/loadEvent.server";
import {
  sendHostCommentNotification,
  sendEventCommentNotification,
  sendCommentReplyNotification,
} from "~/lib/events/emails.server";
import { isNotificationEnabled } from "~/lib/notifications.server";
import type { NotificationType } from "~/lib/notifications";
import { findUserById } from "~/lib/repositories/user.server";

type Recipient = { userId: string; name: string; email: string };

/**
 * Drops anyone already covered by a more specific notification this comment
 * already triggered (see notifyCommentPosted's ordering) and anyone who's
 * opted out of `type`, leaving only who should actually get this email.
 */
async function filterNotifiable(
  candidates: Recipient[],
  type: NotificationType,
  alreadyNotified: Set<string>,
  dbOrTx: DbOrTx,
): Promise<Recipient[]> {
  const unnotified = candidates.filter((c) => !alreadyNotified.has(c.userId));
  const enabled = await Promise.all(
    unnotified.map((c) => isNotificationEnabled(c.userId, type, dbOrTx)),
  );
  return unnotified.filter((_c, i) => enabled[i]);
}

/**
 * Fans a new comment out to the three audiences #143 asks for, each person
 * notified at most once even if they qualify for more than one reason —
 * a reply's thread participants take precedence (most specific to what
 * actually happened), then the event's hosts, then its other confirmed
 * attendees. The comment's own author is never notified about their own
 * comment.
 */
export async function notifyCommentPosted(
  comment: typeof eventComments.$inferSelect,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  // Nothing to tell anyone about yet if the comment isn't actually visible.
  if (comment.moderationStatus !== "visible") return;

  const [loaded, author] = await Promise.all([
    loadEvent(comment.eventId, dbOrTx),
    findUserById(dbOrTx, comment.userId),
  ]);
  if (!loaded || !author) return;
  const { event } = loaded;
  const series = loaded.series ?? null;

  const alreadyNotified = new Set<string>([comment.userId]);

  if (comment.parentCommentId != null) {
    const participants = await getCommentThreadParticipants(
      comment.eventId,
      comment.parentCommentId,
      dbOrTx,
    );
    const notifiable = await filterNotifiable(
      participants,
      "commentReply",
      alreadyNotified,
      dbOrTx,
    );
    await Promise.all(
      notifiable.map((p) =>
        sendCommentReplyNotification(
          p,
          author,
          event,
          series,
          comment.body,
        ).catch(console.error),
      ),
    );
    notifiable.forEach((p) => alreadyNotified.add(p.userId));
  }

  const hosts = await getEventHosts(comment.eventId, dbOrTx);
  const notifiableHosts = await filterNotifiable(
    hosts.map((h) => ({ userId: h.userId, name: h.name, email: h.email })),
    "hostComment",
    alreadyNotified,
    dbOrTx,
  );
  await Promise.all(
    notifiableHosts.map((h) =>
      sendHostCommentNotification(h, author, event, series, comment.body).catch(
        console.error,
      ),
    ),
  );
  notifiableHosts.forEach((h) => alreadyNotified.add(h.userId));

  const attendees = await getAllConfirmedAttendees(comment.eventId, dbOrTx);
  const notifiableAttendees = await filterNotifiable(
    attendees,
    "eventComment",
    alreadyNotified,
    dbOrTx,
  );
  await Promise.all(
    notifiableAttendees.map((a) =>
      sendEventCommentNotification(
        a,
        author,
        event,
        series,
        comment.body,
      ).catch(console.error),
    ),
  );
}
