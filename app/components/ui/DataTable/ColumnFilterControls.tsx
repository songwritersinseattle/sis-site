import { CaretDownIcon } from "@radix-ui/react-icons";
import type { RowData } from "@tanstack/react-table";
import clsx from "clsx";
import { Popover } from "radix-ui";
import type { ReactNode } from "react";
import { useState } from "react";
import { useDebouncedCommittedValue } from "~/lib/useDebouncedCommittedValue";
import type {
  ColumnFilterConfig,
  ColumnFilterOption,
} from "./columnFilterTypes";
import type { AppTableColumn } from "./tableFactory";

const inputClassName = "w-full border-2 border-black px-1 py-0.5 text-xs";

/**
 * Renders the control appropriate for a column's `ColumnFilterConfig` (see
 * `columnFilterTypes.ts`), bound to that column's filter state
 * (`column.getFilterValue()`/`setFilterValue()`). Used by `DataTable` to
 * build its per-column filter row — not meant to be rendered directly by
 * table callers, who only need to set `meta.filter` on their column defs.
 */
export function ColumnFilterControl<TData extends RowData>({
  column,
  filter,
}: {
  column: AppTableColumn<TData>;
  filter: ColumnFilterConfig;
}) {
  switch (filter.type) {
    case "text":
      return (
        <TextColumnFilter column={column} placeholder={filter.placeholder} />
      );
    case "select":
      return (
        <SelectColumnFilter
          column={column}
          options={filter.options}
          allLabel={filter.allLabel}
          label={filter.label}
          clearable={filter.clearable}
        />
      );
    case "multiSelect":
      return (
        <MultiSelectColumnFilter
          column={column}
          options={filter.options}
          label={filter.label}
        />
      );
    case "dateRange":
      return <DateRangeColumnFilter column={column} label={filter.label} />;
    default: {
      const exhaustive: never = filter;
      throw new Error(
        `Unhandled column filter type: ${JSON.stringify(exhaustive)}`,
      );
    }
  }
}

function TextColumnFilter<TData extends RowData>({
  column,
  placeholder,
}: {
  column: AppTableColumn<TData>;
  placeholder?: string;
}) {
  const committedValue = (column.getFilterValue() as string | undefined) ?? "";
  const [value, setValue] = useDebouncedCommittedValue(committedValue, (next) =>
    column.setFilterValue(next || undefined),
  );

  return (
    <input
      type="text"
      value={value}
      onChange={(e) => setValue(e.target.value)}
      placeholder={placeholder}
      aria-label={placeholder}
      className={inputClassName}
    />
  );
}

function SelectColumnFilter<TData extends RowData>({
  column,
  options,
  allLabel = "All",
  label,
  clearable = true,
}: {
  column: AppTableColumn<TData>;
  options: readonly ColumnFilterOption[];
  allLabel?: string;
  label?: string;
  clearable?: boolean;
}) {
  // A non-clearable select has no "unset" state of its own to fall back to —
  // default to its first option so the control never renders with nothing
  // selected.
  const value =
    (column.getFilterValue() as string | undefined) ??
    (clearable ? "" : (options[0]?.value ?? ""));

  return (
    <select
      value={value}
      onChange={(e) => column.setFilterValue(e.target.value || undefined)}
      aria-label={label}
      className={inputClassName}
    >
      {clearable && <option value="">{allLabel}</option>}
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

/**
 * Shared shell for a filter whose real control is too wide for the filter
 * row (a checklist, a pair of date inputs): a compact trigger button showing
 * `summary`, opening a Radix `Popover` with `children` as its content. Used
 * by the "multiSelect" and "dateRange" controls below.
 */
function FilterPopover({
  label,
  summary,
  children,
}: {
  label?: string;
  summary: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          aria-label={label}
          className={clsx(
            inputClassName,
            "flex items-center justify-between gap-1",
          )}
        >
          <span className="truncate">{summary}</span>
          <CaretDownIcon aria-hidden className="shrink-0 text-gray-400" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={4}
          className="z-50 border-2 border-black bg-white p-2 text-xs"
        >
          {children}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function MultiSelectColumnFilter<TData extends RowData>({
  column,
  options,
  label,
}: {
  column: AppTableColumn<TData>;
  options: readonly ColumnFilterOption[];
  label?: string;
}) {
  const value = (column.getFilterValue() as string[] | undefined) ?? [];

  function toggle(optionValue: string) {
    const next = value.includes(optionValue)
      ? value.filter((v) => v !== optionValue)
      : [...value, optionValue];
    column.setFilterValue(next.length ? next : undefined);
  }

  const summary =
    value.length === 0
      ? (label ?? "All")
      : value.length === 1
        ? (options.find((o) => o.value === value[0])?.label ?? value[0])
        : `${value.length} selected`;

  return (
    <FilterPopover label={label} summary={summary}>
      <ul className="flex flex-col whitespace-nowrap">
        {options.map((option) => (
          <li key={option.value}>
            <label className="flex cursor-pointer items-center gap-2 px-1 py-1 hover:bg-gray-100">
              <input
                type="checkbox"
                checked={value.includes(option.value)}
                onChange={() => toggle(option.value)}
              />
              {option.label}
            </label>
          </li>
        ))}
      </ul>
    </FilterPopover>
  );
}

function DateRangeColumnFilter<TData extends RowData>({
  column,
  label = "Filter by date",
}: {
  column: AppTableColumn<TData>;
  label?: string;
}) {
  const value =
    (column.getFilterValue() as { from?: string; to?: string } | undefined) ??
    {};

  function setRange(next: { from?: string; to?: string }) {
    column.setFilterValue(next.from || next.to ? next : undefined);
  }

  const summary =
    value.from || value.to
      ? `${value.from ?? "…"} – ${value.to ?? "…"}`
      : "Any date";

  return (
    <FilterPopover label={label} summary={summary}>
      <div className="flex flex-col gap-2">
        <label className="flex flex-col gap-1">
          From
          <input
            type="date"
            value={value.from ?? ""}
            onChange={(e) =>
              setRange({ ...value, from: e.target.value || undefined })
            }
            className={inputClassName}
          />
        </label>
        <label className="flex flex-col gap-1">
          To
          <input
            type="date"
            value={value.to ?? ""}
            onChange={(e) =>
              setRange({ ...value, to: e.target.value || undefined })
            }
            className={inputClassName}
          />
        </label>
      </div>
    </FilterPopover>
  );
}
