import { db, type DbOrTx } from "~/lib/db";
import type { ReadDb } from "~/lib/db-context";
import { reports, type ReportKind } from "~/lib/db/schema";
import { sendReportedNotification } from "~/lib/events/emails.server";
import { loadEvent } from "~/lib/events/loadEvent.server";
import type { NotificationType } from "~/lib/notifications";
import {
  getSuperadminRecipients,
  isNotificationEnabled,
} from "~/lib/notifications.server";
import { findCommentById } from "~/lib/repositories/eventComments.server";
import { findAdById } from "~/lib/repositories/classifiedAds.server";
import { findMessageContext } from "~/lib/repositories/messages.server";
import {
  findReportByReporter,
  insertReport,
  listOpenReports,
  resolveReportsAbout,
} from "~/lib/repositories/reports.server";
import { listParticipants } from "~/lib/repositories/conversationParticipants.server";
import { findUserById } from "~/lib/repositories/user.server";

/**
 * The one path for a member reporting something to admins (#207): report it,
 * show whether the viewer already has, and tell admins. A kind of target
 * only supplies what's particular to it (how to find it, who owns it, what
 * to call it in the email) in `TARGET_NOUN`, `targetMatch` and
 * `describeTarget` below; everything else is shared.
 */
export type ReportTarget =
  | { kind: "classified_ad"; adId: number }
  | { kind: "message"; messageId: number }
  | { kind: "conversation"; conversationId: number }
  | { kind: "event_comment"; commentId: number };

export type ReportResult = { error: string } | { ok: true; isNew: boolean };

/** What to call each kind of target in error messages. */
const TARGET_NOUN: Record<ReportKind, string> = {
  classified_ad: "ad",
  message: "message",
  conversation: "conversation",
  event_comment: "comment",
};

type DescribedTarget = {
  /** Their own content can't be reported; null if nobody owns it. */
  ownerId: string | null;
  /**
   * If set, only these members may report it, and anyone else is told it
   * doesn't exist (so they can't probe which ids are there). Omitted for
   * things any member can see.
   */
  participantIds?: string[];
  /** The target columns to store on the report row. */
  columns: Pick<
    typeof reports.$inferInsert,
    "classifiedAdId" | "messageId" | "conversationId" | "eventCommentId"
  >;
  /**
   * What an admin is told, and where they go to look at it. Nothing in it
   * should quote private content: a message report's email only says that a
   * message was reported and links to the queue.
   */
  summary: {
    subject: string;
    /** What was reported, finishing the sentence "<reporter> reported …". */
    description: string;
    /** A site path. */
    url: string;
    ctaLabel: string;
    /** Quoted in the email, for content that's already public. */
    quote?: string;
  };
  /** The admin preference that can turn off the email for this kind. */
  notificationType: NotificationType;
};

async function getParticipantIds(
  conversationId: number,
  dbOrTx: ReadDb,
): Promise<string[]> {
  const rows = await listParticipants(dbOrTx, conversationId);
  return rows.map((r) => r.userId);
}

/** Looks the target up; null if it doesn't exist. */
async function describeTarget(
  target: ReportTarget,
  dbOrTx: ReadDb,
): Promise<DescribedTarget | null> {
  switch (target.kind) {
    case "classified_ad": {
      const ad = await findAdById(dbOrTx, target.adId);
      if (!ad) return null;
      return {
        ownerId: ad.posterId,
        columns: { classifiedAdId: ad.id },
        summary: {
          subject: "Classified ad reported",
          description: `the classified ad "${ad.title}"`,
          url: "/admin/classifieds/reports",
          ctaLabel: "Review in moderation queue",
        },
        notificationType: "classifiedAdReported",
      };
    }
    case "message": {
      const message = await findMessageContext(dbOrTx, target.messageId);
      if (!message) return null;
      return {
        ownerId: message.senderUserId,
        participantIds: await getParticipantIds(message.conversationId, dbOrTx),
        columns: { messageId: message.id },
        summary: {
          subject: "Message reported",
          description: "a message",
          url: "/admin/users/message-reports",
          ctaLabel: "Review in moderation queue",
        },
        notificationType: "messageReported",
      };
    }
    case "conversation": {
      const participantIds = await getParticipantIds(
        target.conversationId,
        dbOrTx,
      );
      // A conversation always has participants, so none means it's gone.
      if (participantIds.length === 0) return null;
      return {
        ownerId: null,
        participantIds,
        columns: { conversationId: target.conversationId },
        summary: {
          subject: "Conversation reported",
          description: "a conversation",
          url: "/admin/users/message-reports",
          ctaLabel: "Review in moderation queue",
        },
        notificationType: "messageReported",
      };
    }
    case "event_comment": {
      const comment = await findCommentById(dbOrTx, target.commentId);
      if (!comment) return null;
      const loaded = await loadEvent(comment.eventId, dbOrTx);
      const title = loaded?.effective.title ?? "Event";
      return {
        ownerId: comment.userId,
        columns: { eventCommentId: comment.id },
        summary: {
          subject: `Comment reported: ${title}`,
          description: `a comment on "${title}"`,
          url: "/admin/events/comments",
          ctaLabel: "Review in moderation queue",
          quote: comment.body,
        },
        notificationType: "commentReported",
      };
    }
  }
}

/**
 * Records a report. Idempotent per (target, reporter): `isNew` says whether
 * it was a genuinely new report, so admins are only notified once (see
 * submitReport, which does both). Nobody can report their own content.
 */
export async function reportTarget(
  target: ReportTarget,
  reporterId: string,
  reason?: string | null,
  dbOrTx: DbOrTx = db,
): Promise<ReportResult> {
  const noun = TARGET_NOUN[target.kind];
  const described = await describeTarget(target, dbOrTx);
  if (
    !described ||
    (described.participantIds && !described.participantIds.includes(reporterId))
  ) {
    return { error: `${capitalize(noun)} not found` };
  }
  if (described.ownerId === reporterId) {
    return { error: `You can't report your own ${noun}` };
  }

  const existing = await findReportByReporter(dbOrTx, target, reporterId);
  if (existing) return { ok: true, isNew: false };

  await insertReport(dbOrTx, {
    kind: target.kind,
    ...described.columns,
    reporterId,
    reason: reason?.trim() || null,
  });
  return { ok: true, isNew: true };
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Whether the viewer has already reported this target, so the page can show
 * "Reported" instead of a Report button — known to the server rather than
 * tracked only in the button's own fetcher state, so it survives a reload.
 */
export async function hasViewerReported(
  target: ReportTarget,
  viewerId: string,
  dbOrTx: ReadDb = db,
): Promise<boolean> {
  const report = await findReportByReporter(dbOrTx, target, viewerId);
  return report !== undefined;
}

/**
 * Emails every superadmin who hasn't opted out that something was reported.
 * Only call it for a genuinely new report (reportTarget's `isNew`).
 */
export async function notifyReported(
  target: ReportTarget,
  reporterId: string,
  reason: string | null,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  const [reporter, described, admins] = await Promise.all([
    findUserById(dbOrTx, reporterId),
    describeTarget(target, dbOrTx),
    getSuperadminRecipients(dbOrTx),
  ]);
  if (!reporter || !described) return;

  const enabled = await Promise.all(
    admins.map((admin) =>
      isNotificationEnabled(admin.userId, described.notificationType, dbOrTx),
    ),
  );

  await Promise.all(
    admins
      .filter((_admin, i) => enabled[i])
      .map((admin) =>
        sendReportedNotification(
          admin,
          reporter,
          described.summary,
          reason,
        ).catch(console.error),
      ),
  );
}

/** The target a stored report row is about. */
function targetOf(row: typeof reports.$inferSelect): ReportTarget {
  switch (row.kind) {
    case "classified_ad":
      return { kind: "classified_ad", adId: row.classifiedAdId! };
    case "message":
      return { kind: "message", messageId: row.messageId! };
    case "conversation":
      return { kind: "conversation", conversationId: row.conversationId! };
    case "event_comment":
      return { kind: "event_comment", commentId: row.eventCommentId! };
  }
}

export type ReportGroup = {
  target: ReportTarget;
  reportCount: number;
  reasons: string[];
  reporterNames: string[];
  /** When the oldest unresolved report of it was made. */
  firstReportedAt: Date;
};

/**
 * The moderation queue's data for one kind of report: every target with at
 * least one unresolved report, oldest first, with several reports of the
 * same target collapsed into one entry. A queue page adds whatever is
 * particular to its kind (the ad itself, its poster) on top of this.
 */
export async function getUnresolvedReports(
  kind: ReportKind | ReportKind[],
  dbOrTx: ReadDb = db,
): Promise<ReportGroup[]> {
  const rows = await listOpenReports(
    dbOrTx,
    Array.isArray(kind) ? kind : [kind],
  );

  const groups = new Map<string, ReportGroup>();
  for (const { report, reporterName } of rows) {
    const target = targetOf(report);
    const key = JSON.stringify(target);
    let group = groups.get(key);
    if (!group) {
      group = {
        target,
        reportCount: 0,
        reasons: [],
        reporterNames: [],
        firstReportedAt: report.createdAt,
      };
      groups.set(key, group);
    }
    group.reportCount += 1;
    group.reporterNames.push(reporterName);
    if (report.reason) group.reasons.push(report.reason);
  }
  return [...groups.values()];
}

/**
 * Marks every report of this target handled (dismissed, or acted on), which
 * takes it out of the queue.
 */
export async function resolveReports(
  target: ReportTarget,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await resolveReportsAbout(dbOrTx, target);
}

/**
 * What a route's report action calls: records the report and, if it's new,
 * tells admins. A failure to send never fails the report.
 */
export async function submitReport(
  target: ReportTarget,
  reporterId: string,
  reason: string | null,
): Promise<ReportResult> {
  const result = await reportTarget(target, reporterId, reason);
  if ("ok" in result && result.isNew) {
    await notifyReported(target, reporterId, reason).catch(console.error);
  }
  return result;
}
