import { Link } from "react-router";
import type { ConversationSummary } from "~/lib/messages.server";

type Props = {
  conversation: ConversationSummary;
};

export function ConversationRow({ conversation }: Props) {
  const {
    conversationId,
    classifiedAd,
    otherParticipants,
    lastMessage,
    hasUnread,
  } = conversation;
  const names = otherParticipants.map((p) => p.name).join(", ") || "Unknown";
  const avatar = otherParticipants[0];

  return (
    <Link
      to={`/messages/${conversationId}`}
      className="flex items-center gap-3 border-2 border-almost-black p-3 hover:bg-light-grey"
    >
      {avatar?.image ? (
        <img
          src={avatar.image}
          alt=""
          className="w-12 h-12 rounded-full object-cover shrink-0"
        />
      ) : (
        <div className="w-12 h-12 rounded-full bg-light-grey shrink-0" />
      )}
      <div className="grow min-w-0">
        <div className="flex items-center gap-2">
          <span className={hasUnread ? "font-bold" : undefined}>{names}</span>
          {hasUnread && (
            <span
              aria-label="Unread"
              className="w-2.5 h-2.5 rounded-full bg-sis-red shrink-0"
            />
          )}
        </div>
        {classifiedAd && (
          <p className="truncate text-xs text-gray-500">
            Re: {classifiedAd.title}
          </p>
        )}
        {lastMessage && (
          <p
            className={`truncate text-sm ${hasUnread ? "font-bold" : "text-gray-600"}`}
          >
            {lastMessage.senderIsSelf ? "You: " : ""}
            {lastMessage.body}
          </p>
        )}
      </div>
      {lastMessage && (
        <span className="text-xs text-gray-500 shrink-0">
          {new Date(lastMessage.createdAt).toLocaleDateString()}
        </span>
      )}
    </Link>
  );
}
