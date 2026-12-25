import { formatHex } from "culori";
import { useId } from "react";
import { TextInput } from "~/components/forms/Forms";
import { TextButton } from "~/components/ui/TextButton";
import { useFieldContext } from "~/lib/field-context";

/**
 * A CSS color field: the browser's native color picker beside a text input.
 * The text input stays the source of truth because stored colors can be any
 * CSS color (named, `rgb()`, etc.), while `<input type="color">` only takes
 * `#rrggbb` and can't represent "no color".
 */
export function ColorPickerField({
  label,
  helpText,
}: {
  label: string;
  helpText?: string;
}) {
  const field = useFieldContext<string | null>();
  const id = useId();
  const value = field.state.value ?? "";

  return (
    <div className="mb-4">
      <label htmlFor={id} className="block font-bold mb-1">
        {label}
      </label>
      <div className="flex items-center gap-3">
        <input
          type="color"
          aria-label={`${label} picker`}
          className="h-11 w-14 shrink-0 cursor-pointer border-2 border-black bg-white p-1"
          value={formatHex(value) ?? "#000000"}
          onChange={(e) => field.handleChange(e.target.value)}
        />
        <TextInput
          id={id}
          name={field.name}
          placeholder="No color"
          value={value}
          onChange={(e) => field.handleChange(e.target.value)}
        />
        {value && (
          <TextButton type="button" onClick={() => field.handleChange("")}>
            Clear
          </TextButton>
        )}
      </div>
      {helpText && <p className="text-xs text-gray-500 mt-1">{helpText}</p>}
    </div>
  );
}
