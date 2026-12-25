import { db, type DbOrTx } from "~/lib/db";
import { sendNewMessageNotificationJob } from "~/jobs/sendNewMessageNotification";
import { listParticipantUserIdsExcept } from "~/lib/repositories/conversationParticipants.server";

/**
 * Kicks off one notification job per other participant in `conversationId`
 * (#199) — called right after a message is inserted, by both of
 * ~/lib/messages.server's message-sending functions. sendNewMessageNotificationJob
 * carries its own delivery delay (see its own module comment) so the
 * consumer has a real chance to see the message already read or the
 * recipient already back on the site by the time it runs, instead of
 * emailing the instant a message is sent.
 *
 * Best-effort like ~/lib/listmonk.server's enqueueListmonkSync: a message
 * has already been sent by the time this runs, and losing the follow-up
 * email notification is much less bad than failing (or rolling back) the
 * send itself over a notification-job hiccup.
 */
export async function enqueueNewMessageNotifications(
  conversationId: number,
  messageId: number,
  senderUserId: string,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  const recipients = await listParticipantUserIdsExcept(
    dbOrTx,
    conversationId,
    senderUserId,
  );

  await Promise.all(
    recipients.map((recipient) =>
      sendNewMessageNotificationJob.perform({
        conversationId,
        messageId,
        recipientUserId: recipient.userId,
      }),
    ),
  );
}
