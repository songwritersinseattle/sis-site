import {
  getReportedComments,
  deleteReportedComment,
  editReportedComment,
  dismissCommentReports,
} from "~/lib/events/commentModeration.server";
import { CommentModerationTools } from "~/components/events/CommentModerationTools";
import { TextLink } from "~/components/ui/TextLink";
import { Route } from "./+types/comments";

export async function loader() {
  const reportedComments = await getReportedComments();
  return { reportedComments };
}

export async function action({ request }: Route.ActionArgs) {
  const formData = await request.formData();
  const actionType = formData.get("_action") as string;
  const commentId = Number(formData.get("commentId"));

  switch (actionType) {
    case "delete": {
      await deleteReportedComment(commentId);
      return { ok: true };
    }
    case "edit": {
      const body = String(formData.get("body") ?? "");
      return editReportedComment(commentId, body);
    }
    case "dismiss": {
      await dismissCommentReports(commentId);
      return { ok: true };
    }
    default:
      throw new Response("Bad Request", { status: 400 });
  }
}

type ReportedComment =
  Route.ComponentProps["loaderData"]["reportedComments"][number];

const ADMIN_ACTION_NAMES = {
  edit: "edit",
  delete: "delete",
  dismiss: "dismiss",
};

function CommentRow({ comment }: { comment: ReportedComment }) {
  return (
    <li className="border-2 border-black p-4 space-y-2">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <span className="font-bold">{comment.authorName}</span>{" "}
          <span className="text-gray-600 text-sm">({comment.authorEmail})</span>
          {comment.authorBanned && (
            <span className="ml-2 text-xs font-bold text-red-600">
              Account suspended
            </span>
          )}
        </div>
        <TextLink to={`/events/${comment.eventId}`} size="sm">
          {comment.eventTitle ?? "Event"}
        </TextLink>
      </div>

      <p className="text-sm text-gray-600">
        Reported {comment.reportCount} time
        {comment.reportCount === 1 ? "" : "s"}
        {comment.reasons.length > 0 && <>: {comment.reasons.join("; ")}</>}
      </p>

      <CommentModerationTools
        comment={{
          id: comment.commentId,
          body: comment.body,
          authorId: comment.authorId,
        }}
        authorBanned={comment.authorBanned}
        actionNames={ADMIN_ACTION_NAMES}
      />
    </li>
  );
}

export default function AdminComments({ loaderData }: Route.ComponentProps) {
  const { reportedComments } = loaderData;

  return (
    <div>
      <h2 className="font-serif text-2xl font-bold mb-6">Comment Moderation</h2>
      {reportedComments.length === 0 ? (
        <p className="text-gray-600">No reported comments right now.</p>
      ) : (
        <ul className="space-y-4">
          {reportedComments.map((comment) => (
            <CommentRow key={comment.commentId} comment={comment} />
          ))}
        </ul>
      )}
    </div>
  );
}
