import { getAbility } from "~/lib/ability.server";
import { requireAuthMiddleware } from "~/lib/auth-middleware";
import { sessionContext, userContext } from "~/lib/auth-context";
import { impersonatedByOf } from "~/lib/impersonation";
import {
  getConversationForParticipant,
  markConversationRead,
  sendMessageToConversation,
} from "~/lib/messages.server";
import { getViewerReportsForConversation } from "~/lib/messageModeration.server";
import { submitReport } from "~/lib/reports.server";
import { Heading1 } from "~/components/ui/Typography";
import { TextLink } from "~/components/ui/TextLink";
import { ClassifiedAdContext } from "./components/ClassifiedAdContext";
import { MessageThread } from "./components/MessageThread";
import { ReportConversationButton } from "./components/ReportButtons";
import { Route } from "./+types/detail";

export const middleware = [requireAuthMiddleware];

function parseConversationId(raw: string | undefined): number {
  const conversationId = Number(raw);
  if (!Number.isInteger(conversationId)) {
    throw new Response("Not Found", { status: 404 });
  }
  return conversationId;
}

export function meta({ loaderData }: Route.MetaArgs) {
  const names =
    loaderData?.conversation.otherParticipants.map((p) => p.name).join(", ") ??
    "Conversation";
  return [
    { title: `${names} – Messages – Songwriters in Seattle` },
    { name: "robots", content: "noindex" },
  ];
}

export async function loader({ params, context }: Route.LoaderArgs) {
  const user = context.get(userContext)!;
  const conversationId = parseConversationId(params.conversationId);

  const ability = await getAbility(context);
  const conversation = await getConversationForParticipant(
    conversationId,
    user.id,
    ability,
  );
  if (!conversation) throw new Response("Not Found", { status: 404 });

  // Viewing as a member (#654) must not leave them looking as if they had
  // read it.
  if (!impersonatedByOf(context.get(sessionContext))) {
    await markConversationRead(conversationId, user.id, ability);
  }

  const viewerReports = await getViewerReportsForConversation(
    conversationId,
    user.id,
  );

  return { conversation, viewerReports };
}

export async function action({ request, params, context }: Route.ActionArgs) {
  const user = context.get(userContext)!;
  const conversationId = parseConversationId(params.conversationId);

  const formData = await request.formData();
  const actionType = formData.get("_action");

  if (actionType === "reply") {
    const body = String(formData.get("body") ?? "");
    const result = await sendMessageToConversation(
      conversationId,
      user.id,
      await getAbility(context),
      body,
    );
    if ("error" in result) return result;
    return { sent: true };
  }

  if (actionType === "reportMessage" || actionType === "reportConversation") {
    const reasonRaw = formData.get("reason");
    const reason = typeof reasonRaw === "string" ? reasonRaw : null;
    if (actionType === "reportMessage") {
      const messageId = Number(formData.get("messageId"));
      if (!Number.isInteger(messageId)) {
        throw new Response("Bad Request", { status: 400 });
      }
      return submitReport({ kind: "message", messageId }, user.id, reason);
    }
    return submitReport(
      { kind: "conversation", conversationId },
      user.id,
      reason,
    );
  }

  throw new Response("Bad Request", { status: 400 });
}

export default function ConversationThread({
  loaderData,
}: Route.ComponentProps) {
  const { conversation, viewerReports } = loaderData;
  const names =
    conversation.otherParticipants.map((p) => p.name).join(", ") || "Unknown";

  return (
    <>
      <TextLink to="/messages" size="sm">
        &larr; Back to messages
      </TextLink>
      <div className="flex items-start justify-between gap-4 mb-4 mt-2">
        <Heading1>{names}</Heading1>
        <ReportConversationButton
          alreadyReported={viewerReports.conversationReported}
        />
      </div>
      {conversation.classifiedAd && (
        <ClassifiedAdContext ad={conversation.classifiedAd} />
      )}
      <MessageThread
        conversation={conversation}
        reportedMessageIds={viewerReports.reportedMessageIds}
      />
    </>
  );
}
