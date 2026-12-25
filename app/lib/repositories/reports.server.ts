import { and, asc, eq, inArray, type SQL } from "drizzle-orm";
import type { DbOrTx, ReadDb } from "~/lib/db";
import {
  conversationParticipants,
  eventComments,
  messages,
  reports,
  user,
} from "~/lib/db/schema";
import type { ReportTarget } from "~/lib/reports.server";

function targetMatch(target: ReportTarget): SQL {
  switch (target.kind) {
    case "classified_ad":
      return eq(reports.classifiedAdId, target.adId);
    case "message":
      return eq(reports.messageId, target.messageId);
    case "conversation":
      return eq(reports.conversationId, target.conversationId);
    case "event_comment":
      return eq(reports.eventCommentId, target.commentId);
  }
}

export async function findReportByReporter(
  db: ReadDb,
  target: ReportTarget,
  reporterId: string,
) {
  return db.query.reports.findFirst({
    where: and(targetMatch(target), eq(reports.reporterId, reporterId)),
    columns: { id: true },
  });
}

/** Unresolved reports of these kinds with who filed each, oldest first. */
export async function listOpenReports(
  db: ReadDb,
  kinds: (typeof reports.$inferSelect)["kind"][],
) {
  return db
    .select({ report: reports, reporterName: user.name })
    .from(reports)
    .innerJoin(user, eq(user.id, reports.reporterId))
    .where(and(inArray(reports.kind, kinds), eq(reports.resolved, false)))
    .orderBy(asc(reports.createdAt), asc(reports.id));
}

/** Unresolved comment reports on one event, with each author's ban flag. */
export async function listOpenCommentReportsOfEvent(
  db: ReadDb,
  eventId: number,
) {
  return db
    .select({
      commentId: reports.eventCommentId,
      reason: reports.reason,
      authorBanned: user.banned,
    })
    .from(reports)
    .innerJoin(eventComments, eq(reports.eventCommentId, eventComments.id))
    .innerJoin(user, eq(eventComments.userId, user.id))
    .where(
      and(
        eq(reports.kind, "event_comment"),
        eq(reports.resolved, false),
        eq(eventComments.eventId, eventId),
      ),
    )
    .orderBy(asc(reports.createdAt), asc(reports.id));
}

export async function listCommentIdsReportedBy(
  db: ReadDb,
  reporterId: string,
  eventId: number,
) {
  return db
    .select({ commentId: reports.eventCommentId })
    .from(reports)
    .innerJoin(eventComments, eq(reports.eventCommentId, eventComments.id))
    .where(
      and(
        eq(reports.kind, "event_comment"),
        eq(reports.reporterId, reporterId),
        eq(eventComments.eventId, eventId),
      ),
    );
}

export async function listMessageIdsReportedBy(
  db: ReadDb,
  reporterId: string,
  conversationId: number,
) {
  // A message report doesn't store its conversation, so go through the
  // message itself.
  return db
    .select({ messageId: reports.messageId })
    .from(reports)
    .innerJoin(messages, eq(reports.messageId, messages.id))
    .innerJoin(
      conversationParticipants,
      eq(messages.senderParticipantId, conversationParticipants.id),
    )
    .where(
      and(
        eq(reports.kind, "message"),
        eq(reports.reporterId, reporterId),
        eq(conversationParticipants.conversationId, conversationId),
      ),
    );
}

export async function insertReport(
  db: DbOrTx,
  values: typeof reports.$inferInsert,
) {
  await db.insert(reports).values(values);
}

export async function resolveReportsAbout(db: DbOrTx, target: ReportTarget) {
  await db.update(reports).set({ resolved: true }).where(targetMatch(target));
}
