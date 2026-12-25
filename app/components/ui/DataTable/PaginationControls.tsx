import type { RowData } from "@tanstack/react-table";
import { Button } from "~/components/ui/Button";
import { useAppTable } from "./tableFactory";

/**
 * Previous/Next pager (plus a rows-per-page select) for a `useAppTable`
 * instance with `rowPaginationFeature` registered (see `tableFactory.ts`).
 * Works the same whether the table paginates on the server
 * (`manualPagination: true` + `rowCount`) or slices rows client-side, since
 * it only calls the feature's public API.
 *
 * `pageSizeOptions` must match whatever the table's own data source (a
 * server loader, typically) actually honors — this component doesn't
 * enforce that; a page size it offers but the loader doesn't recognize
 * would silently fall back to that loader's own default.
 */
export function PaginationControls<TData extends RowData>({
  table,
  pageSizeOptions,
}: {
  table: ReturnType<typeof useAppTable<TData>>;
  pageSizeOptions?: readonly number[];
}) {
  const { pageIndex, pageSize } = table.state.pagination;
  const rowCount = table.getRowCount();
  const pageCount = table.getPageCount();
  const firstRow = rowCount === 0 ? 0 : pageIndex * pageSize + 1;
  const lastRow = Math.min(rowCount, (pageIndex + 1) * pageSize);

  return (
    <div className="mt-4 flex items-center justify-between text-sm">
      <span>
        {rowCount === 0
          ? "No results"
          : `${firstRow}–${lastRow} of ${rowCount}`}
      </span>
      <div className="flex items-center gap-3">
        {pageSizeOptions && (
          <label className="flex items-center gap-1">
            Rows per page
            <select
              className="border-2 border-black py-1"
              value={pageSize}
              onChange={(e) => table.setPageSize(Number(e.target.value))}
            >
              {pageSizeOptions.map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </label>
        )}
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!table.getCanPreviousPage()}
          onClick={() => table.previousPage()}
        >
          Previous
        </Button>
        <span>
          Page {pageCount === 0 ? 0 : pageIndex + 1} of {pageCount}
        </span>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!table.getCanNextPage()}
          onClick={() => table.nextPage()}
        >
          Next
        </Button>
      </div>
    </div>
  );
}
