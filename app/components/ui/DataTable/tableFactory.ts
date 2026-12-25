import {
  columnFilteringFeature,
  createFilteredRowModel,
  createSortedRowModel,
  createTableHook,
  filterFn_includesString,
  globalFilteringFeature,
  metaHelper,
  rowPaginationFeature,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_datetime,
  sortFn_text,
  tableFeatures,
  type RowData,
} from "@tanstack/react-table";
import type { DataTableColumnMeta } from "./columnFilterTypes";

/**
 * Shared feature set for every table built with this factory: sorting, plus
 * column and global (search-box) filtering, plus pagination state/APIs
 * (`table.getState().pagination`, `previousPage()`, `getPageCount()`, etc.).
 *
 * Deliberately not registering `paginatedRowModel`: every current consumer
 * either shows everything on one page (small client-side tables — pagination
 * state just goes unused) or paginates on the server (`manualPagination:
 * true` + `rowCount`, which needs the pagination *state*, not row-slicing).
 * A future table that wants the row model to slice pages client-side should
 * add `paginatedRowModel` to this registration then — it won't affect the
 * server-paginated tables above, since `manualPagination: true` makes them
 * skip that row model regardless of whether it's registered.
 */
export const dataTableFeatures = tableFeatures({
  columnFilteringFeature,
  globalFilteringFeature,
  filteredRowModel: createFilteredRowModel(),
  filterFns: { includesString: filterFn_includesString },
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: {
    alphanumeric: sortFn_alphanumeric,
    text: sortFn_text,
    datetime: sortFn_datetime,
  },
  rowPaginationFeature,
  // Type-only — lets any column def's `meta` carry a `filter` config (see
  // `columnFilterTypes.ts`) with full inference, e.g.
  // `columnHelper.accessor("name", { meta: { filter: { type: "text" } } })`.
  columnMeta: metaHelper<DataTableColumnMeta>(),
});

export const { createAppColumnHelper, useAppTable, useTableContext } =
  createTableHook({
    features: dataTableFeatures,
  });

/** A `useAppTable` instance for a given row type — shorthand used across the DataTable components. */
export type AppTableInstance<TData extends RowData> = ReturnType<
  typeof useAppTable<TData>
>;

/** A single column of an `AppTableInstance` — what `header.column` and `table.getAllColumns()[n]` resolve to. */
export type AppTableColumn<TData extends RowData> = ReturnType<
  AppTableInstance<TData>["getAllColumns"]
>[number];
