import { db, type DbOrTx } from "~/lib/db";
import { getUnresolvedReports, hasViewerReported } from "~/lib/reports.server";
import {
  deleteMessage,
  listMessageConversationIds,
  listThreadMessages,
} from "~/lib/repositories/messages.server";
import { listMessageIdsReportedBy } from "~/lib/repositories/reports.server";
import { listParticipantsForModeration } from "~/lib/repositories/conversationParticipants.server";

// How many messages before a reported message the admin queue shows for
// context — enough to see what it was replying to without exposing the whole
// private thread when the reporter only flagged one message.
const CONTEXT_MESSAGE_COUNT = 3;

export type ReportedMessageLine = {
  id: number;
  body: string;
  createdAt: Date;
  senderUserId: string;
  senderName: string;
  // True for the specific message a message-level report is about.
  isReported: boolean;
};

export type ReportedMessageParticipant = {
  userId: string;
  name: string;
  email: string;
  banned: boolean;
  messagingSuspended: boolean;
};

export type ReportedMessageItem = {
  // "message" = one message was reported (shown with a little preceding
  // context); "conversation" = the reporter flagged the whole thread (shown
  // in full).
  kind: "message" | "conversation";
  conversationId: number;
  messageId: number | null;
  reportCount: number;
  reasons: string[];
  reporterNames: string[];
  participants: ReportedMessageParticipant[];
  messages: ReportedMessageLine[];
};

/**
 * The admin moderation queue for messages (#200) — every message or
 * conversation with at least one unresolved report, one item per reported
 * target (several reports of the same target collapse into one item), built
 * on the generic reports table (#492).
 */
export async function getReportedMessages(
  dbOrTx: DbOrTx = db,
): Promise<ReportedMessageItem[]> {
  const groups = (
    await getUnresolvedReports(["message", "conversation"], dbOrTx)
  ).sort((a, b) => a.firstReportedAt.getTime() - b.firstReportedAt.getTime());
  if (groups.length === 0) return [];

  // A message report doesn't store its conversation; look it up.
  const reportedMessageIds = groups.flatMap(({ target }) =>
    target.kind === "message" ? [target.messageId] : [],
  );
  const conversationOfMessage = new Map<number, number>();
  if (reportedMessageIds.length > 0) {
    const rows = await listMessageConversationIds(dbOrTx, reportedMessageIds);
    for (const row of rows)
      conversationOfMessage.set(row.id, row.conversationId);
  }

  const targets = groups.flatMap((group) => {
    const { target } = group;
    if (target.kind !== "message" && target.kind !== "conversation") return [];
    const conversationId =
      target.kind === "conversation"
        ? target.conversationId
        : conversationOfMessage.get(target.messageId);
    // The message was deleted after it was reported; its reports cascade away.
    if (conversationId === undefined) return [];
    return [
      {
        group,
        conversationId,
        messageId: target.kind === "message" ? target.messageId : null,
      },
    ];
  });
  if (targets.length === 0) return [];

  const conversationIds = [...new Set(targets.map((t) => t.conversationId))];
  const [participantRows, messageRows] = await Promise.all([
    listParticipantsForModeration(dbOrTx, conversationIds),
    listThreadMessages(dbOrTx, conversationIds),
  ]);

  return targets.map(({ group, conversationId, messageId }) => {
    const thread = messageRows.filter(
      (m) => m.conversationId === conversationId,
    );
    let visible = thread;
    if (messageId !== null) {
      const index = thread.findIndex((m) => m.id === messageId);
      visible = thread.slice(
        Math.max(0, index - CONTEXT_MESSAGE_COUNT),
        index + 1,
      );
    }
    return {
      kind: messageId === null ? "conversation" : "message",
      conversationId,
      messageId,
      reportCount: group.reportCount,
      reasons: group.reasons,
      reporterNames: group.reporterNames,
      participants: participantRows
        .filter((p) => p.conversationId === conversationId)
        .map((p) => ({
          userId: p.userId,
          name: p.name,
          email: p.email,
          banned: p.banned ?? false,
          messagingSuspended: p.messagingRestrictionId !== null,
        })),
      messages: visible.map((m) => ({
        id: m.id,
        body: m.body,
        createdAt: m.createdAt,
        senderUserId: m.senderUserId,
        senderName: m.senderName,
        isReported: m.id === messageId,
      })),
    };
  });
}

/**
 * What the viewer has already reported in one conversation, so the thread
 * view can show "Reported" instead of a Report button — server-known rather
 * than tracked only in the button's own fetcher state, so it survives a
 * reload (see hasViewerReported).
 */
export async function getViewerReportsForConversation(
  conversationId: number,
  viewerId: string,
  dbOrTx: DbOrTx = db,
): Promise<{ conversationReported: boolean; reportedMessageIds: number[] }> {
  const [conversationReported, messageRows] = await Promise.all([
    hasViewerReported(
      { kind: "conversation", conversationId },
      viewerId,
      dbOrTx,
    ),
    listMessageIdsReportedBy(dbOrTx, viewerId, conversationId),
  ]);
  return {
    conversationReported,
    reportedMessageIds: messageRows.flatMap((r) =>
      r.messageId === null ? [] : [r.messageId],
    ),
  };
}

/**
 * Removes a reported message for good. Unlike comments (soft-deleted via
 * moderationStatus), messages have no hidden state, so this deletes the row;
 * its reports go with it via the FK cascade, which is what empties it from
 * the queue.
 */
export async function deleteReportedMessage(
  messageId: number,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await deleteMessage(dbOrTx, messageId);
}
