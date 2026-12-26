import { useEffect, useState } from "react";
import { LocalDateTime } from "~/components/LocalDateTime";
import { Link, useFetcher } from "react-router";
import { Popover } from "radix-ui";
import { Heading2 } from "~/components/ui/Typography";
import { Button } from "~/components/ui/Button";
import { ReportButton } from "~/components/ReportButton";
import { CommentModerationTools } from "~/components/events/CommentModerationTools";
import { TextLink } from "~/components/ui/TextLink";
import { TextButton } from "~/components/ui/TextButton";
import { Markdown } from "~/components/ui/Markdown";
import type { EventComment } from "~/lib/events/comments.server";
import type { CommentReportSummary } from "~/lib/events/commentModeration.server";
import { useWhenChanged } from "~/lib/hooks/useWhenChanged";

type CommentNode = EventComment & { replies: CommentNode[] };

function buildCommentTree(comments: EventComment[]): CommentNode[] {
  const nodesById = new Map<number, CommentNode>(
    comments.map((comment) => [comment.id, { ...comment, replies: [] }]),
  );
  const roots: CommentNode[] = [];
  for (const comment of comments) {
    const node = nodesById.get(comment.id)!;
    const parent =
      comment.parentCommentId != null
        ? nodesById.get(comment.parentCommentId)
        : null;
    if (parent) {
      parent.replies.push(node);
    } else {
      roots.push(node);
    }
  }
  return roots;
}

type CommentFormProps = {
  parentCommentId: number | null;
  onSubmitted?: () => void;
};

function CommentForm({ parentCommentId, onSubmitted }: CommentFormProps) {
  const fetcher = useFetcher<{ error?: string }>();
  const [body, setBody] = useState("");
  const pending = fetcher.state !== "idle";
  const result = pending ? undefined : fetcher.data;

  useWhenChanged(result, (settled) => {
    if (settled && !settled.error) setBody("");
  });

  useEffect(() => {
    if (result && !result.error) onSubmitted?.();
    // Only re-run when the fetcher settles with fresh data — including
    // onSubmitted would refire this whenever the parent re-creates the
    // callback (e.g. every render of CommentItem).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);

  return (
    <fetcher.Form method="post" className="flex flex-col gap-2">
      <input type="hidden" name="_action" value="comment" />
      {parentCommentId != null && (
        <input type="hidden" name="parentCommentId" value={parentCommentId} />
      )}
      <textarea
        name="body"
        value={body}
        onChange={(e) => setBody(e.target.value)}
        required
        rows={parentCommentId != null ? 2 : 3}
        placeholder={
          parentCommentId != null ? "Write a reply…" : "Write a comment…"
        }
        className="border-2 border-almost-black p-2 w-full"
      />
      {fetcher.data?.error && (
        <p className="text-red-600 text-sm">⚠ {fetcher.data.error}</p>
      )}
      <div>
        <Button type="submit" size="sm" disabled={pending || !body.trim()}>
          {pending
            ? "Posting…"
            : parentCommentId != null
              ? "Reply"
              : "Post comment"}
        </Button>
      </div>
    </fetcher.Form>
  );
}

const EVENT_PAGE_MODERATION_ACTION_NAMES = {
  edit: "moderateEditComment",
  delete: "moderateDeleteComment",
  dismiss: "moderateDismissReports",
};

/**
 * The moderator-only "⚠ Reported" indicator/link (#144 follow-up) — pops up
 * the same edit/delete/dismiss tools as /admin/events/comments right on the event
 * page, so a moderator doesn't have to leave the thread to act on a report.
 * Only rendered when commentReportSummaries has an entry for this comment,
 * i.e. it has at least one unresolved report.
 */
function ModerationPopover({
  comment,
  report,
}: {
  comment: { id: number; body: string; authorId: string };
  report: CommentReportSummary;
}) {
  const [open, setOpen] = useState(false);

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <TextButton
          size="sm"
          className="font-semibold text-red-600 hover:cursor-pointer"
        >
          ⚠ Reported ({report.reportCount})
        </TextButton>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          sideOffset={6}
          className="bg-white border-2 border-almost-black p-4 w-80 shadow-lg space-y-3 z-50"
        >
          <div>
            <p className="text-sm font-semibold">
              Reported {report.reportCount} time
              {report.reportCount === 1 ? "" : "s"}
            </p>
            {report.reasons.length > 0 && (
              <p className="text-sm text-gray-600">
                {report.reasons.join("; ")}
              </p>
            )}
            {report.authorBanned && (
              <p className="text-xs font-bold text-red-600 mt-1">
                Account suspended
              </p>
            )}
          </div>

          <CommentModerationTools
            comment={comment}
            authorBanned={report.authorBanned}
            actionNames={EVENT_PAGE_MODERATION_ACTION_NAMES}
            showBody={false}
            onActionSubmitted={() => setOpen(false)}
          />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function CommentAuthor({ comment }: { comment: CommentNode }) {
  const author = (
    <>
      {comment.authorImage ? (
        <img
          src={comment.authorImage}
          alt=""
          className="w-6 h-6 rounded-full object-cover"
        />
      ) : (
        <span className="w-6 h-6 rounded-full bg-gray-300" />
      )}
      <span className="font-medium">{comment.authorName}</span>
    </>
  );

  if (!comment.authorProfileLinkable) {
    return <span className="flex items-center gap-2">{author}</span>;
  }
  return (
    <Link
      to={`/members/${comment.authorId}`}
      className="flex items-center gap-2 hover:underline"
    >
      {author}
    </Link>
  );
}

type CommentItemProps = {
  comment: CommentNode;
  userId: string | null;
  isModerator: boolean;
  commentReportSummaries: Record<number, CommentReportSummary> | null;
  commentsEnabled: boolean;
  depth?: number;
};

function CommentItem({
  comment,
  userId,
  isModerator,
  commentReportSummaries,
  commentsEnabled,
  depth = 0,
}: CommentItemProps) {
  const [replying, setReplying] = useState(false);
  const report = commentReportSummaries?.[comment.id] ?? null;

  // A moderator-removed comment: keep its place in the tree (so replies to
  // it stay correctly nested) but show a neutral placeholder instead of the
  // real body/author — comments.server.ts already strips those server-side.
  if (comment.hidden) {
    return (
      <li className={depth > 0 ? "mt-4 ml-8" : "mt-4"}>
        <p className="text-sm italic text-gray-500">
          This comment was removed by a moderator.
        </p>
        {comment.replies.length > 0 && (
          <ul>
            {comment.replies.map((reply) => (
              <CommentItem
                key={reply.id}
                comment={reply}
                userId={userId}
                isModerator={isModerator}
                commentReportSummaries={commentReportSummaries}
                commentsEnabled={commentsEnabled}
                depth={depth + 1}
              />
            ))}
          </ul>
        )}
      </li>
    );
  }

  return (
    <li className={depth > 0 ? "mt-4 ml-8" : "mt-4"}>
      <div className="flex items-center gap-2">
        <CommentAuthor comment={comment} />
        <span className="text-xs text-gray-500">
          <LocalDateTime value={comment.createdAt} />
        </span>
      </div>
      <Markdown
        content={comment.body}
        breaks
        openLinksInNewTab
        className="mt-1 [&>:first-child]:mt-0 [&>:last-child]:mb-0"
      />
      <div className="flex items-center gap-3">
        {userId && commentsEnabled && (
          <TextButton
            size="sm"
            className="text-gray-600 hover:cursor-pointer"
            onClick={() => setReplying((r) => !r)}
          >
            {replying ? "Cancel" : "Reply"}
          </TextButton>
        )}
        {userId && userId !== comment.authorId && (
          <ReportButton
            action="reportComment"
            fields={{ commentId: String(comment.id) }}
            alreadyReported={comment.reportedByViewer}
            confirmTitle="Report this comment?"
          />
        )}
        {isModerator && report && (
          <ModerationPopover comment={comment} report={report} />
        )}
      </div>
      {replying && (
        <div className="mt-2 ml-8">
          <CommentForm
            parentCommentId={comment.id}
            onSubmitted={() => setReplying(false)}
          />
        </div>
      )}
      {comment.replies.length > 0 && (
        <ul>
          {comment.replies.map((reply) => (
            <CommentItem
              key={reply.id}
              comment={reply}
              userId={userId}
              isModerator={isModerator}
              commentReportSummaries={commentReportSummaries}
              commentsEnabled={commentsEnabled}
              depth={depth + 1}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

type EventCommentsProps = {
  eventId: number;
  comments: EventComment[];
  // Non-hidden comments in the thread — all a logged-out viewer is shown.
  commentCount: number;
  userId: string | null;
  isModerator: boolean;
  commentReportSummaries: Record<number, CommentReportSummary> | null;
  commentsEnabled: boolean;
};

export function EventComments({
  eventId,
  comments,
  commentCount,
  userId,
  isModerator,
  commentReportSummaries,
  commentsEnabled,
}: EventCommentsProps) {
  if (!userId) {
    return (
      <div>
        <Heading2 className="mb-3">Comments</Heading2>
        <p className="text-gray-700">
          {commentCount === 0
            ? "No comments yet. "
            : `${commentCount} ${commentCount === 1 ? "comment" : "comments"}. `}
          <TextLink
            to={`/login?redirect=${encodeURIComponent(`/events/${eventId}`)}`}
            className="font-semibold"
          >
            Log in
          </TextLink>{" "}
          {commentsEnabled
            ? "to read the discussion and leave a comment."
            : "to read the discussion."}
        </p>
      </div>
    );
  }

  const tree = buildCommentTree(comments);

  return (
    <div>
      <Heading2 className="mb-3">Comments</Heading2>
      {!commentsEnabled ? (
        <p className="text-gray-700 italic">
          Comments are disabled for this event.
        </p>
      ) : (
        <CommentForm parentCommentId={null} />
      )}
      {tree.length === 0 ? (
        <p className="text-gray-600 mt-4">No comments yet.</p>
      ) : (
        <ul className="mt-4">
          {tree.map((comment) => (
            <CommentItem
              key={comment.id}
              comment={comment}
              userId={userId}
              isModerator={isModerator}
              commentReportSummaries={commentReportSummaries}
              commentsEnabled={commentsEnabled}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
