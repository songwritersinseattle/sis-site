export type ColumnFilterOption = { value: string; label: string };

/**
 * Declares what kind of filter control a column gets and how its value is
 * shaped. Set via `meta: { filter: {...} }` on a column def — `DataTable`
 * renders a filter row automatically for any column with this set (see
 * `ColumnFilterControls.tsx`), no extra wiring needed beyond connecting
 * `columnFilters`/`onColumnFiltersChange` to `useAppTable` the same way
 * `sorting`/`onSortingChange` already is (see `useUrlTableState.ts` for the
 * server-side case, `app/routes/admin/users.tsx` for a full example).
 *
 * The filter *value* shape tracks the type: `"text"` and `"select"` store a
 * `string`, `"multiSelect"` a `string[]`, `"dateRange"` a
 * `{ from?: string; to?: string }` (ISO `YYYY-MM-DD`, either end optional).
 * `columnFilterParams.ts` encodes/decodes those three shapes as a single
 * `?f_<columnId>=` URL param without needing to know which of these types
 * produced the value.
 *
 * `"multiSelect"` and `"dateRange"` render as a compact trigger button that
 * opens a popover (a checklist, or stacked From/To date inputs) rather than
 * a full-width control, so a table with several of them doesn't blow out the
 * filter row's width — see `ColumnFilterControls.tsx`'s `FilterPopover`.
 */
export type ColumnFilterConfig =
  | { type: "text"; placeholder?: string }
  | {
      type: "select";
      options: readonly ColumnFilterOption[];
      allLabel?: string;
      /** Accessible name for the `<select>` — it has no visible label of its own. */
      label?: string;
      /**
       * When `false`, don't prepend the built-in blank `allLabel` option that
       * clears the filter to `undefined` — use this when "unset" isn't a
       * meaningful state of its own (e.g. the loader treats an absent filter
       * as some non-"all" default), and put an explicit "show everything"
       * value of your own in `options` instead. Defaults to `true`.
       */
      clearable?: boolean;
    }
  | {
      type: "multiSelect";
      options: readonly ColumnFilterOption[];
      /** Accessible name for the popover trigger button — it has no visible label of its own. */
      label?: string;
    }
  | {
      type: "dateRange";
      /** Accessible name for the popover trigger button. Defaults to "Filter by date". */
      label?: string;
    };

export type DataTableColumnMeta = {
  filter?: ColumnFilterConfig;
};
