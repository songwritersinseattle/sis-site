import { useId } from "react";
import { SelectInput } from "~/components/forms/Forms";
import type { TermOption } from "~/lib/postAdmin.server";
import { formatTermIds, parseTermIds } from "../postForm";

/**
 * Picks tags or categories for a post: the chosen ones as removable chips and
 * a menu of the rest. Only existing terms can be picked; new ones are made
 * with the term admin. The value is the term ids joined by commas (see
 * postForm.ts), so it plugs into a form field.
 */
export function TermPicker({
  label,
  noun,
  terms,
  value,
  onChange,
}: {
  label: string;
  /** What one is called, for the menu: "tag", "category". */
  noun: string;
  /** Only the terms of one kind. */
  terms: TermOption[];
  value: string;
  onChange: (value: string) => void;
}) {
  const menuId = useId();
  const chosen = parseTermIds(value);
  const chosenTerms = terms.filter((term) => chosen.includes(term.id));
  const available = terms.filter((term) => !chosen.includes(term.id));

  return (
    <div>
      <span className="block font-bold mb-1 text-sm">{label}</span>
      {chosenTerms.length > 0 && (
        <ul className="flex flex-wrap gap-2 mb-2">
          {chosenTerms.map((term) => (
            <li
              key={term.id}
              className="flex items-center gap-1 border-2 border-black px-2 py-0.5 text-sm"
            >
              {term.name}
              <button
                type="button"
                aria-label={`Remove ${term.name}`}
                className="px-1 font-bold hover:text-sis-red"
                onClick={() =>
                  onChange(formatTermIds(chosen.filter((id) => id !== term.id)))
                }
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      {available.length > 0 && (
        <>
          <label htmlFor={menuId} className="sr-only">
            Add a {noun}
          </label>
          <SelectInput
            id={menuId}
            value=""
            className="text-sm"
            options={[
              { value: "", label: `Add a ${noun}…` },
              ...available.map((term) => ({
                value: String(term.id),
                label: term.name,
              })),
            ]}
            onChange={(event) => {
              const id = Number(event.target.value);
              if (id) onChange(formatTermIds([...chosen, id]));
            }}
          />
        </>
      )}
    </div>
  );
}
