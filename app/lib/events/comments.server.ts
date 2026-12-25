import { getUserPhotoUrls } from "~/lib/userPhotos.server";
import { db, type DbOrTx } from "~/lib/db";
import { eventComments } from "~/lib/db/schema";
import { getLinkableProfileIds } from "~/lib/users.server";
import { findEventById } from "~/lib/repositories/events.server";
import {
  countVisibleComments,
  findCommentById,
  insertComment,
  listCommentsOfEvent,
  listThreadParticipantRows,
} from "~/lib/repositories/eventComments.server";
import { listCommentIdsReportedBy } from "~/lib/repositories/reports.server";

export type EventComment = {
  id: number;
  parentCommentId: number | null;
  body: string;
  createdAt: Date;
  authorId: string;
  authorName: string;
  authorImage: string | null;
  // Whether the author's /members/:userId page would load for this viewer —
  // false for a profile that would 404 (invisible, deactivated, or an
  // unclaimed placeholder account), so the thread never links to a dead
  // page. Always false for a hidden comment.
  authorProfileLinkable: boolean;
  // Whether the current viewer has already reported this comment (#144) —
  // null for a logged-out viewer, since reporting requires an account.
  // Server-known rather than tracked only in the report button's own
  // fetcher state, so it survives a fresh page load instead of resetting.
  reportedByViewer: boolean;
  // A moderator's "hidden" removal (#144). Still included (rather than
  // filtered out here) so a reply to a removed comment stays correctly
  // nested under it instead of getting orphaned to the top level — the
  // route component renders a neutral placeholder in place of body/author
  // for a hidden comment instead of hiding the row outright, and body/
  // authorName/authorImage are blanked below so the real (possibly
  // spam/abusive) content never reaches the client at all.
  hidden: boolean;
};

export async function getEventComments(
  eventId: number,
  viewerId: string | null = null,
  dbOrTx: DbOrTx = db,
): Promise<EventComment[]> {
  const rawRows = await listCommentsOfEvent(dbOrTx, eventId);

  // Comments only ever load for a signed-in viewer, so a logged-out viewer
  // simply gets no links.
  const linkableAuthorIds = viewerId
    ? await getLinkableProfileIds(
        rawRows.map((r) => r.author.id),
        viewerId,
        dbOrTx,
      )
    : new Set<string>();
  const photos = await getUserPhotoUrls(
    rawRows.map(({ author }) => author.id),
    dbOrTx,
  );

  // Reporting requires an account, so a logged-out viewer never has one.
  const reportedByViewer = new Set(
    viewerId
      ? (await listCommentIdsReportedBy(dbOrTx, viewerId, eventId)).map(
          (r) => r.commentId,
        )
      : [],
  );

  return rawRows.map(({ moderationStatus, author, ...row }) => {
    const hidden = moderationStatus === "hidden";
    return {
      ...row,
      authorProfileLinkable: !hidden && linkableAuthorIds.has(author.id),
      body: hidden ? "" : row.body,
      authorId: author.id,
      authorName: hidden ? "" : author.name,
      authorImage: hidden ? null : (photos.get(author.id) ?? null),
      hidden,
      reportedByViewer: reportedByViewer.has(row.id),
    };
  });
}

// Count of a thread's comments (replies included) that aren't moderator-
// hidden — what a logged-out viewer is shown in place of the thread itself,
// so nothing but a number leaves the server for them.
export async function countVisibleEventComments(
  eventId: number,
  dbOrTx: DbOrTx = db,
): Promise<number> {
  return countVisibleComments(dbOrTx, eventId);
}

export type CreateEventCommentOptions = {
  eventId: number;
  userId: string;
  body: string;
  parentCommentId: number | null;
};

export async function createEventComment(
  { eventId, userId, body, parentCommentId }: CreateEventCommentOptions,
  dbOrTx: DbOrTx = db,
): Promise<{ error: string } | { comment: typeof eventComments.$inferSelect }> {
  const trimmedBody = body.trim();
  if (!trimmedBody) return { error: "Comment can't be empty" };

  const event = await findEventById(dbOrTx, eventId);
  if (!event) return { error: "Event not found" };
  if (!event.commentsEnabled) {
    return { error: "Comments are disabled for this event" };
  }

  if (parentCommentId != null) {
    const parent = await findCommentById(dbOrTx, parentCommentId);
    if (!parent || parent.eventId !== eventId) {
      return { error: "Comment not found" };
    }
  }

  const comment = await insertComment(dbOrTx, {
    eventId,
    userId,
    body: trimmedBody,
    parentCommentId,
  });
  return { comment };
}

export type CommentThreadParticipant = {
  userId: string;
  name: string;
  email: string;
};

/**
 * Everyone who's posted in the same top-level thread as `commentId` — walks
 * up its parentCommentId chain to find the thread's root, then collects the
 * distinct authors of every (non-hidden) comment under that root. Used by
 * commentNotifications.server.ts to notify "someone replied to a thread
 * you're part of" (#143) on a reply, not just the immediate parent's author.
 */
export async function getCommentThreadParticipants(
  eventId: number,
  commentId: number,
  dbOrTx: DbOrTx = db,
): Promise<CommentThreadParticipant[]> {
  const rows = await listThreadParticipantRows(dbOrTx, eventId);

  const byId = new Map(rows.map((r) => [r.id, r]));
  let root = byId.get(commentId);
  if (!root) return [];
  while (root.parentCommentId != null) {
    const parent = byId.get(root.parentCommentId);
    if (!parent) break;
    root = parent;
  }

  const childrenByParent = new Map<number, typeof rows>();
  for (const row of rows) {
    if (row.parentCommentId == null) continue;
    const siblings = childrenByParent.get(row.parentCommentId) ?? [];
    siblings.push(row);
    childrenByParent.set(row.parentCommentId, siblings);
  }

  const participants = new Map<string, CommentThreadParticipant>();
  const stack = [root];
  while (stack.length > 0) {
    const node = stack.pop()!;
    participants.set(node.userId, { userId: node.userId, ...node.author });
    stack.push(...(childrenByParent.get(node.id) ?? []));
  }
  return [...participants.values()];
}
