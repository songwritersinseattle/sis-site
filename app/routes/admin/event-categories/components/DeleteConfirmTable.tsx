import { useState, type ReactNode } from "react";
import { Button } from "~/components/ui/Button";
import { ConfirmDialog } from "~/components/ui/ConfirmDialog";

export type DeleteConfirmColumn<T> = {
  header: string;
  render: (row: T) => ReactNode;
  className?: string;
};

type Props<T> = {
  rows: T[];
  columns: DeleteConfirmColumn<T>[];
  getId: (row: T) => number;
  getLabel: (row: T) => string;
  emptyMessage: string;
  /**
   * Lowercase noun used in the confirm dialog copy, e.g. "field" or "tier".
   * Only meaningful alongside onDelete — provide both or neither.
   */
  itemDescription?: string;
  /**
   * Omit to render a plain table with no delete column — for a table like a
   * series' per-tier defaults, which edits values on a fixed set of rows
   * rather than adding/removing them.
   */
  onDelete?: (id: number) => void | Promise<void>;
};

/**
 * A table of rows, optionally with a per-row "Delete" button that opens a
 * shared confirm dialog. Used by FieldsPanel and TiersPanel (with delete) and
 * SeriesTierDefaultsPanel (without), which otherwise duplicated this exact
 * table shape.
 */
export function DeleteConfirmTable<T>({
  rows,
  columns,
  getId,
  getLabel,
  emptyMessage,
  itemDescription,
  onDelete,
}: Props<T>) {
  const [deleteTarget, setDeleteTarget] = useState<T | null>(null);

  if (rows.length === 0) {
    return <p className="text-gray-500 text-sm mb-6">{emptyMessage}</p>;
  }

  return (
    <div className="overflow-x-auto mb-6">
      <table className="w-full border-collapse">
        <thead>
          <tr className="border-b-2 border-black text-left">
            {columns.map((col) => (
              <th key={col.header} className="pb-2 pr-4">
                {col.header}
              </th>
            ))}
            {onDelete && (
              <th className="pb-2">
                <span className="sr-only">Actions</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={getId(row)} className="border-b border-gray-200">
              {columns.map((col) => (
                <td key={col.header} className={col.className ?? "py-2 pr-4"}>
                  {col.render(row)}
                </td>
              ))}
              {onDelete && (
                <td className="py-2">
                  <Button
                    type="button"
                    className="text-sm bg-red-600 hover:bg-red-800"
                    onClick={() => setDeleteTarget(row)}
                  >
                    Delete
                  </Button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>

      {onDelete && (
        <ConfirmDialog
          open={deleteTarget !== null}
          onOpenChange={(open) => !open && setDeleteTarget(null)}
          title={`Delete ${itemDescription}?`}
          description={
            <>
              Are you sure you want to delete the {itemDescription}{" "}
              <strong>{deleteTarget ? getLabel(deleteTarget) : ""}</strong>?
              This cannot be undone.
            </>
          }
          confirmLabel="Delete"
          destructive
          onConfirm={async () => {
            if (!deleteTarget) return;
            await onDelete(getId(deleteTarget));
            setDeleteTarget(null);
          }}
        />
      )}
    </div>
  );
}
