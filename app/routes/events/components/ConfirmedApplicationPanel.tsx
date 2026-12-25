import { useState } from "react";
import { useFetcher } from "react-router";
import { ConfirmDialog } from "~/components/ui/ConfirmDialog";
import { TextButton } from "~/components/ui/TextButton";

type Props = {
  registrationId: number;
  label: string;
  tierIsPriced?: boolean;
};

export function ConfirmedApplicationPanel({
  registrationId,
  label,
  tierIsPriced,
}: Props) {
  const withdrawFetcher = useFetcher();
  const [withdrawConfirming, setWithdrawConfirming] = useState(false);

  return (
    <div className="space-y-3">
      <p>
        You&rsquo;re confirmed as {label.toLowerCase()} for this event — no need
        to apply again.
      </p>
      <TextButton
        size="sm"
        className="text-red-600"
        disabled={withdrawFetcher.state !== "idle"}
        onClick={() => setWithdrawConfirming(true)}
      >
        Withdraw
      </TextButton>

      <ConfirmDialog
        open={withdrawConfirming}
        onOpenChange={(open) => !open && setWithdrawConfirming(false)}
        title={`Withdraw as ${label}?`}
        description={
          tierIsPriced
            ? `Are you sure you want to withdraw? You'll be removed from the roster and any payment you made will be refunded.`
            : `Are you sure you want to withdraw? You'll be removed from the roster.`
        }
        confirmLabel="Withdraw"
        destructive
        onConfirm={async () => {
          await withdrawFetcher.submit(
            {
              _action: "withdrawConfirmedRegistration",
              registrationId: String(registrationId),
            },
            { method: "post" },
          );
        }}
      />
    </div>
  );
}
