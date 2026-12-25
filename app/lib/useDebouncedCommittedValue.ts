import { useEffect, useState } from "react";
import { useWhenChanged } from "~/lib/hooks/useWhenChanged";
import { useDebouncedValue } from "./useDebouncedValue";

/**
 * Local draft state for a controlled value that's expensive to commit on
 * every keystroke (e.g. it drives a server round-trip): debounces before
 * calling `commit`, and re-syncs the draft when `committedValue` changes
 * from outside (e.g. browser back/forward navigating to a different value).
 *
 * Used by `GlobalFilterInput` and the "text" column filter in
 * `ColumnFilterControls.tsx` — reuse this for any future debounced-and
 * -committed input rather than re-implementing the sync/debounce dance.
 */
export function useDebouncedCommittedValue<T>(
  committedValue: T,
  commit: (value: T) => void,
  delayMs = 250,
): [T, (value: T) => void] {
  const [draft, setDraft] = useState(committedValue);
  const debounced = useDebouncedValue(draft, delayMs);

  useWhenChanged(committedValue, setDraft);

  useEffect(() => {
    if (debounced !== committedValue) commit(debounced);
    // Only commit once the debounced value itself settles — `committedValue`
    // and `commit` are read fresh via this render's closure, and including
    // them here would refire this on every render instead of once per
    // settled value.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced]);

  return [draft, setDraft];
}
