import { useRef, useState } from "react";
import { useFetcher } from "react-router";
import TextareaAutosize from "react-textarea-autosize";
import { PaperPlaneIcon } from "@radix-ui/react-icons";
import { LocalDateTime } from "~/components/LocalDateTime";
import { Button } from "~/components/ui/Button";
import { Markdown } from "~/components/ui/Markdown";
import Spinner from "~/components/ui/Spinner";
import type { ConversationDetail } from "~/lib/messages.server";
import { ReportMessageButton } from "./ReportButtons";
import { useWhenChanged } from "~/lib/hooks/useWhenChanged";

const REPLY_MAX_ROWS = 5;

type MessageItemProps = {
  message: ConversationDetail["messages"][number];
  alreadyReported: boolean;
};

function MessageItem({ message, alreadyReported }: MessageItemProps) {
  const { senderIsSelf } = message;

  return (
    <li
      className={`flex items-end gap-2 ${senderIsSelf ? "flex-row-reverse text-right" : ""}`}
    >
      {message.senderImage ? (
        <img
          src={message.senderImage}
          alt=""
          className="w-8 h-8 rounded-full object-cover shrink-0"
        />
      ) : (
        <div className="w-8 h-8 rounded-full bg-light-grey shrink-0" />
      )}
      <div className="max-w-[75%]">
        <div className="text-xs text-gray-500">
          {message.senderName} &middot;{" "}
          <LocalDateTime value={message.createdAt} />
          {!senderIsSelf && (
            <>
              {" "}
              &middot;{" "}
              <ReportMessageButton
                messageId={message.id}
                alreadyReported={alreadyReported}
              />
            </>
          )}
        </div>
        {/* The rounded-2xl bubble gets one corner (the one nearest its
            avatar) flattened to rounded-md, and the after: pseudo-element
            fills that flattened corner with a same-color triangle — the
            combination reads as a speech-balloon tail pointing at the
            avatar, iMessage-style. prose-a: sets markdown link color
            directly rather than going through global.css's prose-sis-red,
            since that class hard-codes a red link color that stays legible
            on the gold bubble but not on the red one. */}
        <Markdown
          content={message.body}
          breaks
          openLinksInNewTab
          className={`relative mt-1 text-left px-3 py-2 rounded-2xl prose-sm prose-p:my-0 after:content-[''] after:absolute after:bottom-0 after:w-3 after:h-3 ${
            senderIsSelf
              ? "bg-sis-red text-white prose-invert prose-a:text-sis-gold rounded-br-md after:right-[-6px] after:bg-sis-red after:[clip-path:polygon(0_0,100%_100%,0_100%)]"
              : "bg-sis-gold text-almost-black prose-a:text-sis-red rounded-bl-md after:left-[-6px] after:bg-sis-gold after:[clip-path:polygon(0_0,100%_0,100%_100%)]"
          }`}
        />
      </div>
    </li>
  );
}

function ReplyForm() {
  const fetcher = useFetcher<{ error?: string; sent?: boolean }>();
  const [body, setBody] = useState("");
  const formRef = useRef<HTMLFormElement>(null);
  const pending = fetcher.state !== "idle";
  const canSend = body.trim() !== "" && !pending;

  // Only reset when the fetcher settles into the sent state, not on every
  // keystroke.
  useWhenChanged(pending ? undefined : fetcher.data, (result) => {
    if (result?.sent) setBody("");
  });

  return (
    <fetcher.Form ref={formRef} method="post" className="mt-4">
      <input type="hidden" name="_action" value="reply" />
      <div className="flex items-end gap-2">
        <TextareaAutosize
          name="body"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            // Enter sends the reply (iMessage-style); Shift+Enter still
            // inserts a newline via the browser's default behavior.
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              if (canSend) formRef.current?.requestSubmit();
            }
          }}
          required
          minRows={1}
          maxRows={REPLY_MAX_ROWS}
          placeholder="Write a reply…"
          className="border-2 border-almost-black p-2 flex-1 resize-none"
        />
        <Button
          type="submit"
          size="icon"
          disabled={!canSend}
          aria-label={pending ? "Sending…" : "Send"}
          className="shrink-0"
        >
          {pending ? <Spinner size="15px" /> : <PaperPlaneIcon aria-hidden />}
        </Button>
      </div>
      {fetcher.data?.error && (
        <p className="text-red-600 text-sm mt-2">⚠ {fetcher.data.error}</p>
      )}
    </fetcher.Form>
  );
}

type MessageThreadProps = {
  // Narrowed to just the field this component actually uses (rather than
  // the full ConversationDetail) so messages/new.tsx (#340) — whose
  // conversation doesn't exist yet, and so has no real id or participant
  // rows — can render this same thread UI for its empty, not-yet-started
  // composer.
  conversation: Pick<ConversationDetail, "messages">;
  reportedMessageIds: number[];
};

export function MessageThread({
  conversation,
  reportedMessageIds,
}: MessageThreadProps) {
  const { messages } = conversation;

  return (
    <div>
      {messages.length === 0 ? (
        <p className="text-gray-600">No messages yet.</p>
      ) : (
        <ul className="flex flex-col gap-4">
          {messages.map((message) => (
            <MessageItem
              key={message.id}
              message={message}
              alreadyReported={reportedMessageIds.includes(message.id)}
            />
          ))}
        </ul>
      )}
      <ReplyForm />
    </div>
  );
}
