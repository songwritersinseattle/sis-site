import { useState } from "react";
import { useFetcher } from "react-router";
import { Button } from "~/components/ui/Button";
import { ConfirmDialog } from "~/components/ui/ConfirmDialog";
import { TextLink } from "~/components/ui/TextLink";

export type ModeratedComment = {
  id: number;
  body: string;
  authorId: string;
};

// Callers post to different routes (the standalone /admin/events/comments queue vs.
// an event page's own action) with different _action names, so the actual
// strings stay caller-owned rather than baked in here.
export type CommentModerationActionNames = {
  edit: string;
  delete: string;
  dismiss: string;
};

type CommentModerationToolsProps = {
  comment: ModeratedComment;
  authorBanned: boolean;
  actionNames: CommentModerationActionNames;
  // The admin queue shows the comment body as part of the row; an inline
  // popover on the event page doesn't need to repeat it since it's already
  // visible in the thread above.
  showBody?: boolean;
  // Lets a containing popover close itself once an action's submitted.
  onActionSubmitted?: () => void;
};

/** Edit/delete/dismiss controls for one reported comment (#144) — shared by the admin moderation queue and the event page's inline moderation popover. */
export function CommentModerationTools({
  comment,
  authorBanned,
  actionNames,
  showBody = true,
  onActionSubmitted,
}: CommentModerationToolsProps) {
  const fetcher = useFetcher<{ error?: string; ok?: boolean }>();
  const [editing, setEditing] = useState(false);
  const [body, setBody] = useState(comment.body);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [confirmingDismiss, setConfirmingDismiss] = useState(false);
  const pending = fetcher.state !== "idle";

  function submit(fields: Record<string, string>) {
    fetcher.submit(fields, { method: "post" });
    onActionSubmitted?.();
  }

  if (editing) {
    return (
      <div className="space-y-2">
        <textarea
          className="w-full border-2 border-almost-black p-2"
          rows={3}
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />
        <div className="flex gap-2">
          <Button
            type="button"
            size="sm"
            onClick={() => {
              submit({
                _action: actionNames.edit,
                commentId: String(comment.id),
                body,
              });
              setEditing(false);
            }}
          >
            Save
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setBody(comment.body);
              setEditing(false);
            }}
          >
            Cancel
          </Button>
        </div>
      </div>
    );
  }

  return (
    <>
      {showBody && <p className="whitespace-pre-wrap">{comment.body}</p>}
      <div className="flex flex-wrap gap-3">
        <Button
          type="button"
          size="sm"
          disabled={pending}
          onClick={() => {
            setBody(comment.body);
            setEditing(true);
          }}
        >
          Edit
        </Button>
        <Button
          type="button"
          size="sm"
          className="bg-red-600 hover:bg-red-800"
          disabled={pending}
          onClick={() => setConfirmingDelete(true)}
        >
          Delete
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={pending}
          onClick={() => setConfirmingDismiss(true)}
        >
          Dismiss
        </Button>
        {!authorBanned && (
          <TextLink
            to={`/admin/users/${comment.authorId}`}
            size="sm"
            className="self-center"
          >
            Suspend account…
          </TextLink>
        )}
      </div>

      <ConfirmDialog
        open={confirmingDismiss}
        onOpenChange={setConfirmingDismiss}
        title="Dismiss this report?"
        description="The report is marked handled and removed from the queue without changing the comment."
        confirmLabel="Dismiss"
        onConfirm={async () =>
          submit({
            _action: actionNames.dismiss,
            commentId: String(comment.id),
          })
        }
      />
      <ConfirmDialog
        open={confirmingDelete}
        onOpenChange={setConfirmingDelete}
        title="Delete this comment?"
        description="The comment is hidden from public view. Suspend the author's account separately if they shouldn't be posting at all."
        confirmLabel="Delete"
        destructive
        onConfirm={async () =>
          submit({
            _action: actionNames.delete,
            commentId: String(comment.id),
          })
        }
      />
    </>
  );
}
