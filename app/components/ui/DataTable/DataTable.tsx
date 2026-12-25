import {
  CaretSortIcon,
  ChevronDownIcon,
  ChevronUpIcon,
} from "@radix-ui/react-icons";
import type { RowData } from "@tanstack/react-table";
import { useState } from "react";
import { FunnelIcon } from "~/components/icons/FunnelIcon";
import { Button } from "~/components/ui/Button";
import { ColumnFilterControl } from "./ColumnFilterControls";
import { useAppTable } from "./tableFactory";

/**
 * Renders a table built with `useAppTable` (see `tableFactory.ts`), styled to
 * match the plain `<table>` markup already used across the admin section
 * (`border-collapse`, `border-b-2 border-black` header rule, `overflow-x-auto`
 * wrapper). Sortable columns (`column.getCanSort()`) get a clickable header
 * with a sort-direction indicator. Global filtering is left to the caller
 * (e.g. render a `GlobalFilterInput` above this component).
 *
 * A per-column filter row for any column whose def sets `meta.filter` (see
 * `columnFilterTypes.ts`) is available behind a "Filters" toggle button,
 * hidden by default — active filters keep applying while the row is
 * collapsed (the button's own label shows how many are active), only its
 * controls are hidden.
 */
export function DataTable<TData extends RowData>({
  table,
}: {
  table: ReturnType<typeof useAppTable<TData>>;
}) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const headerGroups = table.getHeaderGroups();
  const leafHeaders = headerGroups.at(-1)?.headers ?? [];
  const hasColumnFilters = leafHeaders.some(
    (header) => header.column.columnDef.meta?.filter,
  );
  const activeFilterCount = table.state.columnFilters.length;

  return (
    <div>
      {hasColumnFilters && (
        <div className="mb-2 flex justify-end">
          <Button
            type="button"
            size="sm"
            variant="outline"
            aria-pressed={filtersOpen}
            onClick={() => setFiltersOpen((open) => !open)}
            className="inline-flex items-center gap-1.5"
          >
            <FunnelIcon aria-hidden />
            Filters
            {activeFilterCount > 0 && ` (${activeFilterCount})`}
          </Button>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            {headerGroups.map((headerGroup) => (
              <tr
                key={headerGroup.id}
                className="border-b-2 border-black text-left"
              >
                {headerGroup.headers.map((header) => (
                  <th key={header.id} className="pb-2 pr-4">
                    {header.isPlaceholder ? null : header.column.getCanSort() ? (
                      <button
                        type="button"
                        aria-label={`Sort by ${columnLabel(header)}`}
                        className="inline-flex items-center gap-1 hover:cursor-pointer hover:text-gray-600"
                        onClick={header.column.getToggleSortingHandler()}
                      >
                        <table.FlexRender header={header} />
                        <SortIndicator sorted={header.column.getIsSorted()} />
                      </button>
                    ) : (
                      <table.FlexRender header={header} />
                    )}
                  </th>
                ))}
              </tr>
            ))}
            {hasColumnFilters && filtersOpen && (
              <tr className="border-b border-gray-200">
                {leafHeaders.map((header) => (
                  <th key={header.id} className="pb-2 pr-4 font-normal">
                    {!header.isPlaceholder &&
                      header.column.columnDef.meta?.filter && (
                        <ColumnFilterControl
                          column={header.column}
                          filter={header.column.columnDef.meta.filter}
                        />
                      )}
                  </th>
                ))}
              </tr>
            )}
          </thead>
          <tbody>
            {table.getRowModel().rows.map((row) => (
              <tr key={row.id} className="border-b border-gray-200">
                {row.getAllCells().map((cell) => (
                  // eslint-disable-next-line jsx-a11y/control-has-associated-label -- FlexRender's output is opaque to the rule; most cells render plain text, and any that render a real control (e.g. a checkbox) label that control directly.
                  <td key={cell.id} className="py-2 pr-4">
                    <table.FlexRender cell={cell} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * A sort-toggle button needs a text label of its own — `FlexRender`'s output
 * isn't statically known to be text, so a11y linting can't see it as one.
 * Falls back to the column id when the header isn't a plain string (e.g. a
 * custom header renderer).
 */
function columnLabel(header: {
  column: { id: string; columnDef: { header?: unknown } };
}): string {
  const { header: headerDef } = header.column.columnDef;
  return typeof headerDef === "string" ? headerDef : header.column.id;
}

function SortIndicator({ sorted }: { sorted: false | "asc" | "desc" }) {
  if (sorted === "asc") return <ChevronUpIcon aria-hidden />;
  if (sorted === "desc") return <ChevronDownIcon aria-hidden />;
  return <CaretSortIcon aria-hidden className="text-gray-400" />;
}
