import { useState } from "react";
import { useFetcher } from "react-router";
import { ConfirmDialog } from "~/components/ui/ConfirmDialog";
import { TextButton } from "~/components/ui/TextButton";

type ReportFetcherData = { error?: string; ok?: boolean };

/**
 * A "Report" link that, after a confirmation, posts `_action` (plus any
 * `fields` identifying the target) to the current route's action, and then
 * shows "Reported". Used wherever a member can flag something to admins:
 * event comments (#144), messages (#200) and classified ads (#207).
 *
 * `alreadyReported` is what the server knows (so it survives a reload); the
 * fetcher's own result covers the moment right after reporting.
 */
export function ReportButton({
  action,
  fields,
  alreadyReported,
  label = "Report",
  confirmTitle,
  reportedClassName = "text-sm text-gray-500",
}: {
  action: string;
  fields?: Record<string, string>;
  alreadyReported: boolean;
  label?: string;
  confirmTitle: string;
  reportedClassName?: string;
}) {
  const fetcher = useFetcher<ReportFetcherData>();
  const [confirming, setConfirming] = useState(false);
  const reported = alreadyReported || fetcher.data?.ok === true;
  const pending = fetcher.state !== "idle";

  if (reported) {
    return <span className={reportedClassName}>Reported</span>;
  }

  return (
    <>
      <TextButton
        type="button"
        disabled={pending}
        size="sm"
        className="text-gray-600 hover:cursor-pointer disabled:opacity-50"
        onClick={() => setConfirming(true)}
      >
        {pending ? "Reporting…" : label}
      </TextButton>
      {fetcher.data?.error && (
        <span className="text-red-600 text-xs ml-2">
          ⚠ {fetcher.data.error}
        </span>
      )}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={confirmTitle}
        description="An admin will review it and decide whether to take action."
        confirmLabel="Report"
        onConfirm={async () =>
          fetcher.submit({ _action: action, ...fields }, { method: "post" })
        }
      />
    </>
  );
}
