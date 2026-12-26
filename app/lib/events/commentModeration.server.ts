import { db, type DbOrTx } from "~/lib/db";
import { getUnresolvedReports, resolveReports } from "~/lib/reports.server";
import {
  listCommentsForModeration,
  updateComment,
} from "~/lib/repositories/eventComments.server";
import { listOpenCommentReportsOfEvent } from "~/lib/repositories/reports.server";

export type ReportedComment = {
  commentId: number;
  body: string;
  moderationStatus: "visible" | "pending" | "hidden";
  createdAt: Date;
  authorId: string;
  authorName: string;
  authorEmail: string;
  authorBanned: boolean;
  eventId: number;
  eventTitle: string | null;
  reportCount: number;
  reasons: string[];
};

/**
 * The admin moderation queue (#144) — every comment with at least one
 * unresolved report, built on the generic reports table (#493). Sorted by
 * the comment's own createdAt, not by when it was reported — simplest option
 * given this list is expected to stay small.
 */
export async function getReportedComments(
  dbOrTx: DbOrTx = db,
): Promise<ReportedComment[]> {
  const groups = await getUnresolvedReports("event_comment", dbOrTx);
  const groupByComment = new Map(
    groups.flatMap((g) =>
      g.target.kind === "event_comment"
        ? [[g.target.commentId, g] as const]
        : [],
    ),
  );
  if (groupByComment.size === 0) return [];

  const comments = await listCommentsForModeration(dbOrTx, [
    ...groupByComment.keys(),
  ]);

  return comments.map(({ id, author, event, ...comment }) => {
    const group = groupByComment.get(id)!;
    return {
      commentId: id,
      ...comment,
      authorId: author.id,
      authorName: author.name,
      authorEmail: author.email,
      authorBanned: author.banned ?? false,
      eventId: event.id,
      eventTitle: event.title,
      reportCount: group.reportCount,
      reasons: group.reasons,
    };
  });
}

export type CommentReportSummary = {
  reportCount: number;
  reasons: string[];
  authorBanned: boolean;
};

/**
 * Unresolved-report info for every reported comment on one event, keyed by
 * commentId — feeds the inline moderation indicator on the event detail page
 * (#144 follow-up) so a moderator doesn't have to go to /admin/events/comments to
 * spot and act on a report. Deliberately scoped to a single event (unlike
 * getReportedComments' full queue) since that's all a detail-page load needs.
 */
export async function getReportSummaryForEvent(
  eventId: number,
  dbOrTx: DbOrTx = db,
): Promise<Map<number, CommentReportSummary>> {
  const rows = await listOpenCommentReportsOfEvent(dbOrTx, eventId);

  const byComment = new Map<number, CommentReportSummary>();
  for (const { commentId, reason, authorBanned } of rows) {
    if (commentId === null) continue;
    let summary = byComment.get(commentId);
    if (!summary) {
      summary = {
        reportCount: 0,
        reasons: [],
        authorBanned: authorBanned ?? false,
      };
      byComment.set(commentId, summary);
    }
    summary.reportCount += 1;
    if (reason) summary.reasons.push(reason);
  }
  return byComment;
}

/** Soft-delete: hides the comment (moderationStatus "hidden") rather than removing the row, and resolves its reports. */
export async function deleteReportedComment(
  commentId: number,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await updateComment(dbOrTx, commentId, { moderationStatus: "hidden" });
  await resolveReports({ kind: "event_comment", commentId }, dbOrTx);
}

export async function editReportedComment(
  commentId: number,
  body: string,
  dbOrTx: DbOrTx = db,
): Promise<{ error: string } | { ok: true }> {
  const trimmedBody = body.trim();
  if (!trimmedBody) return { error: "Comment can't be empty" };

  await updateComment(dbOrTx, commentId, { body: trimmedBody });
  await resolveReports({ kind: "event_comment", commentId }, dbOrTx);
  return { ok: true };
}

/** Marks the report(s) handled without changing the comment — for a report that turns out not to need action. */
export async function dismissCommentReports(
  commentId: number,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await resolveReports({ kind: "event_comment", commentId }, dbOrTx);
}
