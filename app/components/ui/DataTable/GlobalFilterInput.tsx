import { MagnifyingGlassIcon } from "@radix-ui/react-icons";
import type { RowData } from "@tanstack/react-table";
import clsx from "clsx";
import type { ComponentProps } from "react";
import { useDebouncedCommittedValue } from "~/lib/useDebouncedCommittedValue";
import { useAppTable } from "./tableFactory";

type GlobalFilterInputProps<TData extends RowData> = {
  table: ReturnType<typeof useAppTable<TData>>;
  /**
   * Delay before committing a keystroke to the table's global filter state.
   * Matches the 250ms used by `UserPickerField`'s search debounce. A table
   * whose global filter drives a server round-trip (manual filtering) needs
   * this; pass `0` for a purely client-side table where every keystroke can
   * re-filter instantly for free.
   */
  debounceMs?: number;
} & Omit<
  ComponentProps<"input">,
  "value" | "defaultValue" | "onChange" | "type"
>;

/** A search box bound to a `useAppTable` instance's global filter state. */
export function GlobalFilterInput<TData extends RowData>({
  table,
  debounceMs = 250,
  className,
  ...props
}: GlobalFilterInputProps<TData>) {
  const committedValue = (table.state.globalFilter as string | undefined) ?? "";
  const [value, setValue] = useDebouncedCommittedValue(
    committedValue,
    (next) => table.setGlobalFilter(next),
    debounceMs,
  );

  return (
    <div className="relative">
      <MagnifyingGlassIcon
        aria-hidden
        className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-gray-400"
      />
      <input
        type="search"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        className={clsx(
          "border-2 border-black py-1.5 pl-7 pr-3 text-sm",
          className,
        )}
        {...props}
      />
    </div>
  );
}
