import { useEffect, useId, useRef, useState } from "react";
import { Popover } from "radix-ui";
import { TextButton } from "~/components/ui/TextButton";
import { useFieldContext } from "~/lib/field-context";
import { useDebouncedValue } from "~/lib/useDebouncedValue";
import type { PublicUserSearchResult } from "~/lib/users.server";

/**
 * Name/email typeahead that resolves to a userId (#269) — lets an admin
 * find someone to grant a capability to without already knowing their
 * exact account email, the way plain email-entry required before. Debounces
 * queries against api/user-search.ts and discards stale responses (a slow
 * early request landing after a later one would otherwise flash outdated
 * results).
 *
 * The results dropdown is a Radix Popover anchored to the input rather
 * than a hand-positioned `absolute` element: Popover.Content portals out
 * of the page flow (so it can't get clipped by an ancestor's overflow the
 * way a plain absolute-positioned div was — see #269's PR history) and its
 * DismissableLayer handles "click outside closes it" correctly, including
 * not misfiring on a click that lands on one of the options themselves.
 */
export function UserPickerField({
  label,
  placeholder,
  initialSelected = null,
}: {
  label?: string;
  placeholder?: string;
  /**
   * Who the field's value already is, for the chip: the field only has their
   * id, and shows a name only for someone picked from a search here.
   */
  initialSelected?: PublicUserSearchResult | null;
}) {
  const field = useFieldContext<string | null>();
  const [selectedCache, setSelected] = useState<PublicUserSearchResult | null>(
    initialSelected,
  );
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PublicUserSearchResult[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [highlighted, setHighlighted] = useState(0);
  const listboxId = useId();
  const requestIdRef = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);

  // `selectedCache` is display-only (name/email/image for the chip) cached
  // from whichever search result set it — the field's own value is the real
  // source of truth. Deriving `selected` from both means an external reset of
  // the field's value reverts to the empty search box instead of leaving the
  // chip showing stale data.
  const selected = field.state.value === null ? null : selectedCache;

  const debouncedQuery = useDebouncedValue(query, 250);

  // Immediate feedback (no debounce): drop stale results and show a loading
  // state for the pending search as soon as the query is long enough to
  // search on, rather than waiting for the debounce below to settle first.
  function updateQuery(next: string) {
    setQuery(next);
    if (next.trim().length < 2) {
      setResults([]);
      setOpen(false);
      setLoading(false);
    } else {
      setLoading(true);
    }
  }

  // The actual search, once the debounce settles.
  useEffect(() => {
    const trimmed = debouncedQuery.trim();
    if (trimmed.length < 2) return;

    const requestId = ++requestIdRef.current;
    void (async () => {
      const response = await fetch(
        `/api/user-search?q=${encodeURIComponent(trimmed)}`,
      );
      if (requestId !== requestIdRef.current) return;
      if (response.ok) {
        const data = (await response.json()) as {
          results: PublicUserSearchResult[];
        };
        setResults(data.results);
        setOpen(true);
        setHighlighted(0);
      }
      setLoading(false);
    })();
  }, [debouncedQuery]);

  function selectResult(result: PublicUserSearchResult) {
    setSelected(result);
    field.handleChange(result.id);
    updateQuery("");
    setResults([]);
    setOpen(false);
  }

  function clearSelection() {
    setSelected(null);
    field.handleChange(null);
  }

  if (selected) {
    return (
      <div>
        {label && <span className="block font-bold mb-1 text-sm">{label}</span>}
        <div className="flex items-center gap-2 border-2 border-black px-2 py-1.5 text-sm">
          {selected.image && (
            <img
              src={selected.image}
              alt=""
              className="w-5 h-5 rounded-full object-cover"
            />
          )}
          <span>
            {selected.name}
            {selected.email && (
              <span className="text-gray-500"> ({selected.email})</span>
            )}
          </span>
          <TextButton size="xs" className="ml-2" onClick={clearSelection}>
            Change
          </TextButton>
        </div>
      </div>
    );
  }

  const showDropdown = open && results.length > 0;

  return (
    <div>
      {label && (
        <label className="block font-bold mb-1 text-sm" htmlFor={listboxId}>
          {label}
        </label>
      )}
      <Popover.Root open={showDropdown} onOpenChange={setOpen}>
        <Popover.Anchor asChild>
          <input
            ref={inputRef}
            id={listboxId}
            type="text"
            role="combobox"
            aria-expanded={showDropdown}
            aria-controls={`${listboxId}-listbox`}
            aria-autocomplete="list"
            autoComplete="off"
            className="border-2 border-black px-2 py-1 text-sm w-64"
            placeholder={placeholder ?? "Search by name or email"}
            value={query}
            onChange={(event) => updateQuery(event.target.value)}
            onFocus={() => results.length > 0 && setOpen(true)}
            onKeyDown={(event) => {
              if (!showDropdown) return;
              if (event.key === "ArrowDown") {
                event.preventDefault();
                setHighlighted((h) => (h + 1) % results.length);
              } else if (event.key === "ArrowUp") {
                event.preventDefault();
                setHighlighted(
                  (h) => (h - 1 + results.length) % results.length,
                );
              } else if (event.key === "Enter") {
                event.preventDefault();
                selectResult(results[highlighted]);
              } else if (event.key === "Escape") {
                setOpen(false);
              }
            }}
          />
        </Popover.Anchor>
        <Popover.Portal>
          <Popover.Content
            align="start"
            sideOffset={4}
            // Keep focus on the input the whole time — a combobox listbox
            // isn't a place focus should ever move to, unlike a normal
            // popover/menu.
            onOpenAutoFocus={(event) => event.preventDefault()}
            onCloseAutoFocus={(event) => event.preventDefault()}
            // Radix's non-modal Popover only exempts Popover.Trigger from
            // "outside" detection, not Popover.Anchor — since we use Anchor
            // (the input must stay interactive, not act as a click-to-open
            // trigger), re-clicking or re-focusing the input while the
            // dropdown is open would otherwise register as an outside
            // interaction and immediately dismiss it.
            onInteractOutside={(event) => {
              if (inputRef.current?.contains(event.target as Node)) {
                event.preventDefault();
              }
            }}
            className="z-50 w-64 border-2 border-black bg-white max-h-56 overflow-y-auto"
          >
            <ul
              // eslint-disable-next-line jsx-a11y/no-noninteractive-element-to-interactive-role, jsx-a11y/prefer-tag-over-role -- this is the WAI-ARIA APG combobox listbox pattern (input[role=combobox] + ul[role=listbox] + li[role=option]); a native <select>/<datalist> can't be driven by fetched, debounced results the way this typeahead needs.
              role="listbox"
              id={`${listboxId}-listbox`}
            >
              {results.map((result, i) => (
                <li
                  key={result.id}
                  // eslint-disable-next-line jsx-a11y/no-noninteractive-element-to-interactive-role, jsx-a11y/prefer-tag-over-role -- part of the same combobox listbox pattern as the <ul> above.
                  role="option"
                  aria-selected={i === highlighted}
                  className={`px-2 py-1 text-sm cursor-pointer flex items-center gap-2 ${
                    i === highlighted ? "bg-gray-200" : ""
                  }`}
                  onMouseDown={(event) => {
                    // Keep focus on the input rather than letting the
                    // browser's default mousedown behavior blur it onto a
                    // non-focusable <li> (which would just drop focus to
                    // <body>) — selecting a person shouldn't kick focus
                    // out of the field.
                    event.preventDefault();
                    selectResult(result);
                  }}
                  onMouseEnter={() => setHighlighted(i)}
                >
                  {result.image && (
                    <img
                      src={result.image}
                      alt=""
                      className="w-5 h-5 rounded-full object-cover"
                    />
                  )}
                  <span>
                    {result.name}
                    {result.email && (
                      <span className="text-gray-500"> ({result.email})</span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      {loading && <p className="text-xs text-gray-500 mt-1">Searching…</p>}
      {open && !loading && results.length === 0 && query.trim().length >= 2 && (
        <p className="text-xs text-gray-500 mt-1">No matches</p>
      )}
    </div>
  );
}
