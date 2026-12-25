import { useFetcher } from "react-router";
import { LocalDateTime } from "~/components/LocalDateTime";
import { userContext } from "~/lib/auth-context";
import {
  liftUserRestriction,
  restrictUser,
} from "~/lib/userRestrictions.server";
import { deactivateUsers } from "~/lib/users.server";
import {
  getReportedMessages,
  deleteReportedMessage,
} from "~/lib/messageModeration.server";
import { resolveReports } from "~/lib/reports.server";
import {
  UserRestrictionControls,
  type RestrictionControls,
} from "~/components/admin/UserRestrictionControls";
import { Button } from "~/components/ui/Button";
import { ConfirmDialog } from "~/components/ui/ConfirmDialog";
import { useState } from "react";
import { Route } from "./+types/message-reports";

export async function loader({ context }: Route.LoaderArgs) {
  const reports = await getReportedMessages();
  return { reports, currentUserId: context.get(userContext)!.id };
}

export async function action({ request, context }: Route.ActionArgs) {
  const currentUserId = context.get(userContext)!.id;
  const formData = await request.formData();
  const actionType = formData.get("_action") as string;
  const targetUserId = String(formData.get("userId") ?? "");
  // The suspend actions below take a client-supplied userId — never let one
  // apply to the acting admin's own account (the UI hides the buttons for
  // it, but the request body isn't trustworthy on its own).
  if (
    (actionType === "suspendMessaging" || actionType === "suspendAccount") &&
    (!targetUserId || targetUserId === currentUserId)
  ) {
    throw new Response("Bad Request", { status: 400 });
  }
  const reason = (formData.get("reason") as string | null)?.trim() || null;

  switch (actionType) {
    case "dismissMessage": {
      await resolveReports({
        kind: "message",
        messageId: Number(formData.get("messageId")),
      });
      return { ok: true };
    }
    case "dismissConversation": {
      await resolveReports({
        kind: "conversation",
        conversationId: Number(formData.get("conversationId")),
      });
      return { ok: true };
    }
    case "deleteMessage": {
      await deleteReportedMessage(Number(formData.get("messageId")));
      return { ok: true };
    }
    case "suspendMessaging": {
      await restrictUser(targetUserId, "messaging", reason);
      return { ok: true };
    }
    case "restoreMessaging": {
      await liftUserRestriction(targetUserId, "messaging");
      return { ok: true };
    }
    case "suspendAccount": {
      await deactivateUsers([targetUserId], reason);
      return { ok: true };
    }
    default:
      throw new Response("Bad Request", { status: 400 });
  }
}

type ReportItem = Route.ComponentProps["loaderData"]["reports"][number];

function ReportActions({ item }: { item: ReportItem }) {
  const fetcher = useFetcher();
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [confirmingDismiss, setConfirmingDismiss] = useState(false);
  const pending = fetcher.state !== "idle";
  const isMessage = item.kind === "message";

  return (
    <>
      <div className="flex flex-wrap gap-3">
        {isMessage && (
          <Button
            type="button"
            size="sm"
            className="bg-red-600 hover:bg-red-800"
            disabled={pending}
            onClick={() => setConfirmingDelete(true)}
          >
            Delete message
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          disabled={pending}
          onClick={() => setConfirmingDismiss(true)}
        >
          Dismiss
        </Button>
      </div>
      <ConfirmDialog
        open={confirmingDismiss}
        onOpenChange={setConfirmingDismiss}
        title="Dismiss this report?"
        description="The report is marked handled and removed from the queue without changing the message or conversation."
        confirmLabel="Dismiss"
        onConfirm={async () =>
          fetcher.submit(
            isMessage
              ? {
                  _action: "dismissMessage",
                  messageId: String(item.messageId),
                }
              : {
                  _action: "dismissConversation",
                  conversationId: String(item.conversationId),
                },
            { method: "post" },
          )
        }
      />
      <ConfirmDialog
        open={confirmingDelete}
        onOpenChange={setConfirmingDelete}
        title="Delete this message?"
        description="The message is permanently removed from the conversation. Suspend the sender's account separately if they shouldn't be messaging at all."
        confirmLabel="Delete"
        destructive
        onConfirm={async () =>
          fetcher.submit(
            { _action: "deleteMessage", messageId: String(item.messageId) },
            { method: "post" },
          )
        }
      />
    </>
  );
}

const MESSAGING_RESTRICTION: RestrictionControls = {
  noun: "messaging",
  suspendAction: "suspendMessaging",
  restoreAction: "restoreMessaging",
  suspendDescription:
    "They won't be able to send messages, but can still read and receive them.",
  restoreDescription: "They'll be able to send messages again.",
};

function ReportRow({
  item,
  currentUserId,
}: {
  item: ReportItem;
  currentUserId: string;
}) {
  return (
    <li className="border-2 border-black p-4 space-y-3">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <span className="font-bold">
          {item.kind === "message"
            ? "Reported message"
            : "Reported conversation"}
        </span>
        <span className="text-sm text-gray-600">
          Between{" "}
          {item.participants.map((p, i) => (
            <span key={p.userId}>
              {i > 0 && ", "}
              {p.name} ({p.email})
              {p.banned && (
                <span className="ml-1 text-xs font-bold text-red-600">
                  suspended
                </span>
              )}
            </span>
          ))}
        </span>
      </div>

      <p className="text-sm text-gray-600">
        Reported {item.reportCount} time{item.reportCount === 1 ? "" : "s"} by{" "}
        {item.reporterNames.join(", ")}
        {item.reasons.length > 0 && <>: {item.reasons.join("; ")}</>}
      </p>

      <ul className="space-y-2 bg-light-grey p-3">
        {item.messages.map((message) => (
          <li
            key={message.id}
            className={message.isReported ? "font-bold" : undefined}
          >
            <div className="text-xs text-gray-500 font-normal">
              {message.senderName} &middot;{" "}
              <LocalDateTime value={message.createdAt} />
              {message.isReported && " · reported"}
            </div>
            <p className="whitespace-pre-wrap">{message.body}</p>
          </li>
        ))}
      </ul>

      <ReportActions item={item} />

      <ul className="space-y-2">
        {item.participants
          .filter((p) => p.userId !== currentUserId)
          .map((p) => (
            <UserRestrictionControls
              key={p.userId}
              userId={p.userId}
              name={p.name}
              banned={p.banned}
              restricted={p.messagingSuspended}
              restriction={MESSAGING_RESTRICTION}
            />
          ))}
      </ul>
    </li>
  );
}

export default function AdminMessageReports({
  loaderData,
}: Route.ComponentProps) {
  const { reports, currentUserId } = loaderData;

  return (
    <div>
      <h2 className="font-serif text-2xl font-bold mb-6">Message Reports</h2>
      {reports.length === 0 ? (
        <p className="text-gray-600">No reported messages right now.</p>
      ) : (
        <ul className="space-y-4">
          {reports.map((item) => (
            <ReportRow
              key={`${item.kind}:${item.messageId ?? item.conversationId}`}
              item={item}
              currentUserId={currentUserId}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
