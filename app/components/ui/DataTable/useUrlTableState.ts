import type {
  ColumnFiltersState,
  OnChangeFn,
  PaginationState,
  SortingState,
} from "@tanstack/react-table";
import { functionalUpdate } from "@tanstack/react-table";
import { useCallback } from "react";
import { useSearchParams } from "react-router";
import { encodeColumnFilterValue } from "./columnFilterParams";

type UrlTableStateOptions = {
  sorting: SortingState;
  /** Defaults to `""` for a table with no `GlobalFilterInput`. */
  globalFilter?: string;
  /**
   * Current per-column filter state, as echoed back by the loader (see
   * `columnFilterParams.ts` for the decode side). Defaults to `[]` for a
   * table with no `meta.filter` columns.
   */
  columnFilters?: ColumnFiltersState;
  pagination: PaginationState;
  defaultPageSize: number;
};

/**
 * Wires a `useAppTable` instance's sorting/globalFilter/columnFilters/
 * pagination state to `useSearchParams`, for a table whose *loader* does the
 * real sorting, filtering, and pagination (`manualSorting`/`manualFiltering`/
 * `manualPagination: true`).
 *
 * Pass the *current* state as returned by the loader — not read back from
 * `useSearchParams` — so `table.state` never shows a sort/filter/page that
 * doesn't match the rows actually on screen (the URL can briefly race ahead
 * of the loader during a pending navigation; loader data can't).
 *
 * Only single-column sorting is supported (there's no `sort2`/`dir2` param);
 * pass `enableMultiSort: false` to `useAppTable` alongside this. Column
 * filters have no such limit — each gets its own `?f_<columnId>=` param (see
 * `columnFilterParams.ts`).
 */
export function useUrlTableState({
  sorting,
  globalFilter = "",
  columnFilters = [],
  pagination,
  defaultPageSize,
}: UrlTableStateOptions) {
  const [, setSearchParams] = useSearchParams();

  const onSortingChange: OnChangeFn<SortingState> = useCallback(
    (updater) => {
      const [next] = functionalUpdate(updater, sorting);
      setSearchParams((prev) => {
        const params = new URLSearchParams(prev);
        if (next) {
          params.set("sort", next.id);
          params.set("dir", next.desc ? "desc" : "asc");
        } else {
          params.delete("sort");
          params.delete("dir");
        }
        params.delete("page");
        return params;
      });
    },
    [sorting, setSearchParams],
  );

  const onColumnFiltersChange: OnChangeFn<ColumnFiltersState> = useCallback(
    (updater) => {
      const next = functionalUpdate(updater, columnFilters);
      setSearchParams((prev) => {
        const params = new URLSearchParams(prev);
        // Clear every column filter this hook currently manages, then set
        // whichever ones are still present in `next` — simpler than diffing
        // to find just the ids that were added, changed, or removed.
        for (const filter of columnFilters) {
          params.delete(`f_${filter.id}`);
        }
        for (const filter of next) {
          params.set(`f_${filter.id}`, encodeColumnFilterValue(filter.value));
        }
        params.delete("page");
        return params;
      });
    },
    [columnFilters, setSearchParams],
  );

  const onGlobalFilterChange: OnChangeFn<string> = useCallback(
    (updater) => {
      const next = functionalUpdate(updater, globalFilter);
      setSearchParams((prev) => {
        const params = new URLSearchParams(prev);
        if (next) {
          params.set("q", next);
        } else {
          params.delete("q");
        }
        params.delete("page");
        return params;
      });
    },
    [globalFilter, setSearchParams],
  );

  const onPaginationChange: OnChangeFn<PaginationState> = useCallback(
    (updater) => {
      const next = functionalUpdate(updater, pagination);
      setSearchParams((prev) => {
        const params = new URLSearchParams(prev);
        if (next.pageIndex > 0) {
          params.set("page", String(next.pageIndex));
        } else {
          params.delete("page");
        }
        if (next.pageSize !== defaultPageSize) {
          params.set("pageSize", String(next.pageSize));
        } else {
          params.delete("pageSize");
        }
        return params;
      });
    },
    [pagination, defaultPageSize, setSearchParams],
  );

  return {
    onSortingChange,
    onGlobalFilterChange,
    onColumnFiltersChange,
    onPaginationChange,
  };
}
