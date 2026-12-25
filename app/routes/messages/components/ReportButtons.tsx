import { ReportButton } from "~/components/ReportButton";

// The messaging pages' metadata lines are text-xs.
const REPORTED_CLASS = "text-xs text-gray-500";

/** Report one message from the other participant to admins (#200). */
export function ReportMessageButton({
  messageId,
  alreadyReported,
}: {
  messageId: number;
  alreadyReported: boolean;
}) {
  return (
    <ReportButton
      action="reportMessage"
      fields={{ messageId: String(messageId) }}
      alreadyReported={alreadyReported}
      confirmTitle="Report this message?"
      reportedClassName={REPORTED_CLASS}
    />
  );
}

/** Report the whole conversation to admins (#200). */
export function ReportConversationButton({
  alreadyReported,
}: {
  alreadyReported: boolean;
}) {
  return (
    <ReportButton
      action="reportConversation"
      alreadyReported={alreadyReported}
      label="Report conversation"
      confirmTitle="Report this conversation?"
      reportedClassName={REPORTED_CLASS}
    />
  );
}
