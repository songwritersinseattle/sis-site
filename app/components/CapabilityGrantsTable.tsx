import { useEffect, useState } from "react";
import { useFetcher } from "react-router";
import { Box } from "~/components/ui/Box";
import { ConfirmDialog } from "~/components/ui/ConfirmDialog";
import { TextButton } from "~/components/ui/TextButton";
import { Heading2 } from "~/components/ui/Typography";
import { useAppForm } from "~/lib/form-contexts";
import type { Capability } from "~/lib/db/schema";
import type { CapabilityGrantRow } from "~/lib/events/capabilityGrants.server";

export type CapabilityColumn = { capability: Capability; label: string };

/**
 * The one fixed set of capability columns every grants table in the app
 * shows — review_applications and manage_events are the only two
 * capabilities that exist (#269), and every scope (event/series/category)
 * manages both the same way, so there's no per-page column customization to
 * support.
 */
export const GRANT_TABLE_COLUMNS: CapabilityColumn[] = [
  { capability: "review_applications", label: "Review" },
  { capability: "manage_events", label: "Manage" },
];

/**
 * A person × capability grants table — rows are people, columns are
 * capabilities, cells are checkboxes (#269). Adding a person is a row of
 * its own, revealed by a "+ Add person" toggle rather than a separate form
 * below the table, so its checkboxes line up under the same Review/Manage
 * columns as everyone else's instead of floating in their own layout.
 */
export function CapabilityGrantsTable({
  title,
  description,
  rows,
  addFieldLabel,
  // e.g. "this event's" / "this series'" / "this category's" and "this
  // event" / "this series" / "this category" — grammar varies enough
  // (plural-looking "series") that it's simpler for each page to hand in
  // the already-correct phrase than to derive it here.
  applicationsPossessive,
  manageSubject,
}: {
  title: string;
  description: React.ReactNode;
  rows: CapabilityGrantRow[];
  addFieldLabel: string;
  applicationsPossessive: string;
  manageSubject: string;
}) {
  const [adding, setAdding] = useState(false);

  return (
    <section className="mb-6">
      <Heading2 className="mb-4">{title}</Heading2>
      <Box>
        <p className="text-sm text-gray-600 mb-4">{description}</p>
        {rows.length === 0 && !adding ? (
          <p className="text-gray-500 mb-4">No one granted yet.</p>
        ) : (
          // No overflow-x-auto wrapper here (unlike most tables in this app)
          // — Person/Review/Manage are narrow enough to never need
          // horizontal scroll, and wrapping in an overflow-x container
          // would force overflow-y to compute as auto too (CSS spec: an
          // ancestor with overflow-x set to anything but visible can't
          // leave overflow-y as visible), clipping AddPersonRow's
          // absolutely-positioned search-results dropdown instead of
          // letting it overlay past the table.
          <table className="w-full text-sm mb-4">
            <thead>
              <tr className="text-left border-b border-gray-300">
                <th className="py-2 pr-4 font-normal">Person</th>
                {GRANT_TABLE_COLUMNS.map((column) => (
                  <th
                    key={column.capability}
                    className="py-2 px-4 font-normal text-center"
                  >
                    {column.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <GrantTableRow
                  key={row.userId}
                  row={row}
                  applicationsPossessive={applicationsPossessive}
                  manageSubject={manageSubject}
                />
              ))}
              {adding && (
                <AddPersonRow
                  addFieldLabel={addFieldLabel}
                  onDone={() => setAdding(false)}
                />
              )}
            </tbody>
          </table>
        )}
        {!adding && (
          <TextButton size="sm" onClick={() => setAdding(true)}>
            + Add person
          </TextButton>
        )}
      </Box>
    </section>
  );
}

function GrantTableRow({
  row,
  applicationsPossessive,
  manageSubject,
}: {
  row: CapabilityGrantRow;
  applicationsPossessive: string;
  manageSubject: string;
}) {
  return (
    <tr className="border-b border-gray-100">
      <td className="py-2 pr-4">
        <span className="flex items-center gap-2">
          {row.image && (
            <img
              src={row.image}
              alt={row.name}
              className="w-6 h-6 rounded-full object-cover"
            />
          )}
          {row.name} <span className="text-gray-500">({row.email})</span>
        </span>
      </td>
      {GRANT_TABLE_COLUMNS.map((column) => (
        <td key={column.capability} className="py-2 px-4 text-center">
          <GrantCheckbox
            row={row}
            column={column}
            applicationsPossessive={applicationsPossessive}
            manageSubject={manageSubject}
          />
        </td>
      ))}
    </tr>
  );
}

function GrantCheckbox({
  row,
  column,
  applicationsPossessive,
  manageSubject,
}: {
  row: CapabilityGrantRow;
  column: CapabilityColumn;
  applicationsPossessive: string;
  manageSubject: string;
}) {
  const fetcher = useFetcher<{ ok: boolean }>();
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const grantId = row.grants[column.capability];
  const checked = grantId !== undefined;

  return (
    <>
      <input
        type="checkbox"
        checked={checked}
        disabled={fetcher.state !== "idle"}
        aria-label={`${column.label}: ${row.name}`}
        onChange={(event) => {
          if (event.target.checked) {
            fetcher.submit(
              {
                _action: "addGrant",
                capability: column.capability,
                email: row.email,
              },
              { method: "post" },
            );
          } else {
            setConfirmingRemove(true);
          }
        }}
      />
      <ConfirmDialog
        open={confirmingRemove}
        onOpenChange={(open) => !open && setConfirmingRemove(false)}
        title={`Remove ${column.label.toLowerCase()} permission?`}
        description={
          <>
            Remove <strong>{row.name}</strong>'s permission to{" "}
            {column.capability === "review_applications"
              ? `review ${applicationsPossessive} applications`
              : `manage ${manageSubject}`}
            ?
          </>
        }
        confirmLabel="Remove"
        destructive
        onConfirm={async () => {
          if (grantId === undefined) return;
          await fetcher.submit(
            { _action: "removeGrant", grantId: String(grantId) },
            { method: "post" },
          );
        }}
      />
    </>
  );
}

/**
 * The expanded "+ Add person" row — a picker cell plus one checkbox per
 * capability, same shape as GrantTableRow. Checking a box grants that one
 * capability immediately (AddPersonCheckbox), same as an existing row's
 * checkbox does; there's no separate "confirm" step because once the
 * grant lands, the person shows up as their own real row (via the
 * revalidated loader data) and this row collapses back to the toggle.
 */
function AddPersonRow({
  addFieldLabel,
  onDone,
}: {
  addFieldLabel: string;
  onDone: () => void;
}) {
  const form = useAppForm({
    defaultValues: { userId: null as string | null },
  });

  return (
    <tr className="border-b border-gray-100">
      {/* eslint-disable-next-line jsx-a11y/control-has-associated-label -- UserPickerField's own <input> already carries a placeholder plus (when selected) a name/email chip; the rule can't see through the form.AppField render-prop indirection to find it. */}
      <td className="py-2 pr-4">
        <div className="flex items-center gap-2">
          <form.AppField
            name="userId"
            children={(field) => (
              <field.UserPickerField placeholder={addFieldLabel} />
            )}
          />
          <TextButton size="xs" className="text-gray-500" onClick={onDone}>
            Cancel
          </TextButton>
        </div>
      </td>
      {GRANT_TABLE_COLUMNS.map((column) => (
        // eslint-disable-next-line jsx-a11y/control-has-associated-label -- AddPersonCheckbox's <input> already has an aria-label; the rule can't see through the form.Subscribe render-prop indirection to find it.
        <td key={column.capability} className="py-2 px-4 text-center">
          <form.Subscribe
            selector={(state) => state.values.userId}
            children={(userId) => (
              <AddPersonCheckbox
                userId={userId}
                capability={column.capability}
                label={column.label}
                onAdded={onDone}
              />
            )}
          />
        </td>
      ))}
    </tr>
  );
}

function AddPersonCheckbox({
  userId,
  capability,
  label,
  onAdded,
}: {
  userId: string | null;
  capability: Capability;
  label: string;
  onAdded: () => void;
}) {
  const fetcher = useFetcher<{ ok: boolean; error?: string }>();

  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data?.ok) onAdded();
  }, [fetcher.state, fetcher.data, onAdded]);

  return (
    <>
      <input
        type="checkbox"
        checked={false}
        disabled={!userId || fetcher.state !== "idle"}
        aria-label={`${label}: new person`}
        onChange={(event) => {
          if (!userId || !event.target.checked) return;
          fetcher.submit(
            { _action: "addGrant", userId, capability },
            { method: "post" },
          );
        }}
      />
      {fetcher.state === "idle" && fetcher.data?.error && (
        <p className="text-red-600 text-xs mt-1">{fetcher.data.error}</p>
      )}
    </>
  );
}
