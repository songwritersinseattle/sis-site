import { useState } from "react";
import { useFetcher } from "react-router";
import { Box } from "~/components/ui/Box";
import { ConfirmDialog } from "~/components/ui/ConfirmDialog";
import { TextButton } from "~/components/ui/TextButton";
import { Heading2 } from "~/components/ui/Typography";
import { useAppForm } from "~/lib/form-contexts";
import type { EventHost } from "~/lib/events/hosts.server";

/**
 * The hosts list + remove-confirmation + add-host form shared by
 * events/manage/access.tsx (scope="event") and admin/series/edit.tsx
 * (scope="series") — the two used to be hand-copied component sets
 * differing only in copy, the submitted action names, and (event-only)
 * a self-removal guard.
 */
export function HostsPanel({
  scope,
  hosts,
  currentUserId,
  intro,
  className,
}: {
  scope: "event" | "series";
  hosts: EventHost[];
  /**
   * Omit at the series level, which — unlike the event level — has never
   * guarded against a host removing themselves.
   */
  currentUserId?: string;
  intro?: React.ReactNode;
  className?: string;
}) {
  const emptyMessage =
    scope === "series"
      ? "No series hosts assigned yet."
      : "No hosts assigned yet.";
  const addLabel = scope === "series" ? "Add series host" : "Add host";

  return (
    <div className={className}>
      <Heading2 className="mb-4">Hosts</Heading2>
      <Box>
        {intro}
        {hosts.length === 0 ? (
          <p className="text-gray-500 mb-4">{emptyMessage}</p>
        ) : (
          <ul className="space-y-2 mb-4">
            {hosts.map((host) => (
              <HostRow
                key={host.userId}
                host={host}
                scope={scope}
                canRemove={
                  currentUserId === undefined || host.userId !== currentUserId
                }
              />
            ))}
          </ul>
        )}
        <AddHostForm scope={scope} addLabel={addLabel} />
      </Box>
    </div>
  );
}

function HostRow({
  host,
  scope,
  canRemove,
}: {
  host: EventHost;
  scope: "event" | "series";
  canRemove: boolean;
}) {
  const fetcher = useFetcher<{ ok: boolean }>();
  const [confirming, setConfirming] = useState(false);
  const removeActionName =
    scope === "series" ? "removeSeriesHost" : "removeHost";

  return (
    <li className="flex items-center justify-between gap-3">
      <span className="flex items-center gap-2">
        {host.image && (
          <img
            src={host.image}
            alt={host.name}
            className="w-8 h-8 rounded-full object-cover"
          />
        )}
        {host.name} <span className="text-gray-500">({host.email})</span>
      </span>
      {canRemove && (
        <>
          <TextButton
            size="xs"
            className="text-red-600"
            disabled={fetcher.state !== "idle"}
            onClick={() => setConfirming(true)}
          >
            Remove
          </TextButton>
          <ConfirmDialog
            open={confirming}
            onOpenChange={(open) => !open && setConfirming(false)}
            title={scope === "series" ? "Remove series host?" : "Remove host?"}
            description={
              scope === "series" ? (
                <>
                  Remove <strong>{host.name}</strong> as a host of this series?
                  They&rsquo;ll keep management access to events they&rsquo;re
                  already an individual host of.
                </>
              ) : (
                <>
                  Remove <strong>{host.name}</strong> as a host of this event?
                </>
              )
            }
            confirmLabel="Remove"
            destructive
            onConfirm={async () => {
              await fetcher.submit(
                { _action: removeActionName, userId: host.userId },
                { method: "post" },
              );
            }}
          />
        </>
      )}
    </li>
  );
}

function AddHostForm({
  scope,
  addLabel,
}: {
  scope: "event" | "series";
  addLabel: string;
}) {
  const fetcher = useFetcher<{ ok: boolean; error?: string }>();
  const addActionName = scope === "series" ? "addSeriesHost" : "addHost";
  const form = useAppForm({
    defaultValues: { userId: null as string | null },
    onSubmit: ({ value }) => {
      if (!value.userId) return;
      fetcher.submit(
        { _action: addActionName, userId: value.userId },
        { method: "post" },
      );
      form.reset();
    },
  });

  return (
    <form.AppForm>
      <form.Form noValidate>
        <div className="flex items-end gap-3 flex-wrap">
          <form.AppField
            name="userId"
            children={(field) => <field.UserPickerField label={addLabel} />}
          />
          <form.Subscribe
            selector={(state) => state.values.userId !== null}
            children={(canSubmit) => (
              <form.SubmitButton
                disabled={!canSubmit}
                submittingContent="Adding…"
              >
                Add host
              </form.SubmitButton>
            )}
          />
        </div>
        {fetcher.state === "idle" && fetcher.data?.error && (
          <p className="text-red-600 text-sm mt-2">{fetcher.data.error}</p>
        )}
      </form.Form>
    </form.AppForm>
  );
}
