import { createExcerpt, truncateWords } from "~/lib/excerpt";
import { sendTemplatedMail } from "~/emails/send";
import { MemberNotification } from "~/emails/templates/MemberNotification.server";
import type { NewMessageNotificationMessage } from "~/lib/messageNotification";
import { NOTIFICATION_TYPES, type NotificationType } from "~/lib/notifications";
import { defineJob, type JobContext } from "./defineJob";
import { findMessageWithSender } from "~/lib/repositories/messages.server";
import { findOverride } from "~/lib/repositories/notificationOverrides.server";
import { findParticipant } from "~/lib/repositories/conversationParticipants.server";
import { findRead } from "~/lib/repositories/messageReads.server";
import { findSessionActiveSince } from "~/lib/repositories/session.server";
import { findUserById } from "~/lib/repositories/user.server";

const NEW_MESSAGE_NOTIFICATION_TYPE: NotificationType = "newMessage";

// Same fallback-to-defaultEnabled rule as ~/lib/notifications.server's
// isNotificationEnabled, reimplemented here so this job stays a plain,
// directly-testable function with no other app-module dependencies beyond
// its JobContext.
async function wantsNewMessageEmail(
  db: JobContext["db"],
  userId: string,
): Promise<boolean> {
  const override = await findOverride(
    db,
    userId,
    NEW_MESSAGE_NOTIFICATION_TYPE,
  );
  return override
    ? override.enabled
    : NOTIFICATION_TYPES[NEW_MESSAGE_NOTIFICATION_TYPE].defaultEnabled;
}

/**
 * Emails a member when they receive a new message (#199), several minutes
 * after the fact rather than immediately (delaySeconds below, under the
 * "sqs" adapter) — that delay is what lets the checks in here tell
 * "recipient hasn't noticed yet" apart from "they already read it in-app or
 * have been back on the site since," which checking those signals the
 * instant a message is sent could never do. Under the "async" adapter
 * (local dev), the delay doesn't apply and this runs immediately — see
 * app/jobs/defineJob.ts's own module comment for why that's still correct
 * for testing, not a gap.
 */
export const sendNewMessageNotificationJob =
  defineJob<NewMessageNotificationMessage>({
    name: "sendNewMessageNotification",
    delaySeconds: 300,
    async handler(notification, { db, mailTransport }) {
      const [messageRow, recipient] = await Promise.all([
        // The sender comes with the message: message -> participant -> user.
        findMessageWithSender(db, notification.messageId),
        findUserById(db, notification.recipientUserId),
      ]);
      // The message or the recipient may have been deleted between enqueue
      // and send — nothing to do, and not a failure worth retrying.
      if (!messageRow || !recipient) return;

      if (!(await wantsNewMessageEmail(db, recipient.id))) return;

      const recipientParticipant = await findParticipant(
        db,
        notification.conversationId,
        recipient.id,
      );
      // No group-thread UI exists to remove a participant yet, but the
      // schema allows it, so this stays defensive rather than assuming the
      // row it itself enqueued is still there.
      if (!recipientParticipant) return;

      const [alreadyRead, activeSinceMessage] = await Promise.all([
        findRead(db, messageRow.id, recipientParticipant.id),
        // Any session touched since the message was sent means the
        // recipient has been back on the site since receiving it — not
        // proof they read *this* message, but a reasonable signal they'll
        // notice the unread badge on their own rather than needing an
        // email nudge for it.
        findSessionActiveSince(db, recipient.id, messageRow.createdAt),
      ]);
      // Already read in-app, or the recipient's been active on the site
      // since it arrived — either way, an email would just be piling on.
      if (alreadyRead || activeSinceMessage) return;

      const sender = messageRow.sender.user;

      const bodyExcerpt = truncateWords(createExcerpt(messageRow.body), 30);

      await sendTemplatedMail({
        transport: mailTransport,
        to: recipient.email,
        subject: `New message from ${sender.name}`,
        element: (
          <MemberNotification
            memberName={recipient.name}
            previewText={`New message from ${sender.name}`}
            bodyLine={`${sender.name} sent you a message:`}
            quote={bodyExcerpt}
            ctaUrl={`https://www.songwritersinseattle.com/messages/${notification.conversationId}`}
            ctaLabel="View conversation"
          />
        ),
      });
    },
  });
