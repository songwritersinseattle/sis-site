import { useState } from "react";
import { useFetcher } from "react-router";
import { Button } from "~/components/ui/Button";
import { ConfirmDialog } from "~/components/ui/ConfirmDialog";

/** What one kind of restriction is called, and the route actions that apply and lift it. */
export type RestrictionControls = {
  /** "messaging", "posting" — fills in "Suspend …", "Restore …", "… suspended". */
  noun: string;
  suspendAction: string;
  restoreAction: string;
  suspendDescription: string;
  restoreDescription: string;
};

/**
 * The moderation controls for one member next to something reported: suspend
 * or restore one capability (messaging, posting ads), or suspend the whole
 * account. Shared by the moderation queues. It posts `restriction`'s actions
 * and `suspendAccount`, each with the member's `userId`, to the route it's
 * rendered in; the route must ignore a `userId` that is the acting admin's.
 */
export function UserRestrictionControls({
  userId,
  name,
  banned,
  restricted,
  restriction,
}: {
  userId: string;
  name: string;
  banned: boolean;
  restricted: boolean;
  restriction: RestrictionControls;
}) {
  const fetcher = useFetcher();
  const [confirmingRestriction, setConfirmingRestriction] = useState(false);
  const [confirmingAccount, setConfirmingAccount] = useState(false);
  const pending = fetcher.state !== "idle";
  const { noun } = restriction;
  const verb = restricted ? "Restore" : "Suspend";
  const restrictionLabel = `${verb} ${noun}`;

  return (
    <li className="flex flex-wrap items-center gap-3">
      <span className="text-sm font-bold">{name}</span>
      {banned ? (
        <span className="text-xs font-bold text-red-600">
          Account suspended
        </span>
      ) : (
        <>
          <Button
            type="button"
            size="sm"
            disabled={pending}
            onClick={() => setConfirmingRestriction(true)}
          >
            {restrictionLabel}
          </Button>
          <ConfirmDialog
            open={confirmingRestriction}
            onOpenChange={setConfirmingRestriction}
            title={`${verb} ${name}'s ${noun}?`}
            description={
              restricted
                ? restriction.restoreDescription
                : restriction.suspendDescription
            }
            confirmLabel={restrictionLabel}
            onConfirm={async () =>
              fetcher.submit(
                {
                  _action: restricted
                    ? restriction.restoreAction
                    : restriction.suspendAction,
                  userId,
                },
                { method: "post" },
              )
            }
          />
          <Button
            type="button"
            size="sm"
            className="bg-red-600 hover:bg-red-800"
            disabled={pending}
            onClick={() => setConfirmingAccount(true)}
          >
            Suspend account
          </Button>
          <ConfirmDialog
            open={confirmingAccount}
            onOpenChange={setConfirmingAccount}
            title={`Suspend ${name}'s account?`}
            description="They're signed out immediately and can't sign back in until an admin reactivates the account from the Users page."
            confirmLabel="Suspend account"
            destructive
            onConfirm={async () =>
              fetcher.submit(
                { _action: "suspendAccount", userId },
                { method: "post" },
              )
            }
          />
        </>
      )}
      {restricted && !banned && (
        <span className="text-xs font-bold text-red-600">
          {noun.charAt(0).toUpperCase() + noun.slice(1)} suspended
        </span>
      )}
    </li>
  );
}
