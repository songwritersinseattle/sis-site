import clsx from "clsx";
import { Form as RadixForm } from "radix-ui";
import React, { useId, type ComponentProps } from "react";
import { Button } from "../ui/Button";

export function Form({ children, ...props }: RadixForm.FormProps) {
  return <RadixForm.Form {...props}>{children}</RadixForm.Form>;
}

export function Field({
  children,
  errors,
  ...props
}: RadixForm.FormFieldProps & { errors?: React.ReactNode[] | null }) {
  return (
    <RadixForm.Field
      {...props}
      className={clsx("mb-4", props.className)}
      serverInvalid={!!errors}
    >
      {children}
      {errors?.map((error, i) => (
        <RadixForm.Message key={i}>{error}</RadixForm.Message>
      ))}
    </RadixForm.Field>
  );
}

export function Label({ children, ...props }: RadixForm.FormLabelProps) {
  return (
    <RadixForm.Label
      {...props}
      className={clsx("block font-bold mb-1", props.className)}
    >
      {children}
    </RadixForm.Label>
  );
}

export function TextInput({ ...props }: ComponentProps<"input">) {
  return (
    <input
      type="text"
      {...props}
      className={clsx(
        "border-2 border-black bg-white px-3 py-2 w-full",
        props.className,
      )}
    />
  );
}

export function TextAreaInput({ ...props }: ComponentProps<"textarea">) {
  return (
    <textarea
      {...props}
      className={clsx(
        "border-2 border-black bg-white px-3 py-2 w-full",
        props.className,
      )}
    />
  );
}

export type SelectOption = {
  value: string;
  label: React.ReactNode;
};

export function SelectInput({
  options,
  ...props
}: ComponentProps<"select"> & { options?: SelectOption[] }) {
  return (
    <select
      {...props}
      className={clsx(
        "border-2 border-black bg-white px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-black",
        props.className,
      )}
    >
      {options?.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function RadioInput({
  label,
  ...props
}: ComponentProps<"input"> & { label: React.ReactNode }) {
  const id = useId();

  return (
    <div className="flex items-center">
      <input id={id} type="radio" className="me-3" {...props} />
      <label htmlFor={id}>{label}</label>
    </div>
  );
}

export function CheckboxInput({
  label,
  ...props
}: ComponentProps<"input"> & { label: React.ReactNode }) {
  const id = useId();

  return (
    <div className="flex items-center">
      <input id={id} type="checkbox" className="me-3" {...props} />
      <label htmlFor={id}>{label}</label>
    </div>
  );
}

export type LabeledFieldProps = {
  name: string;
  label: React.ReactNode;
  input: React.ReactNode;
  errors?: React.ReactNode[] | null;
  helpText?: React.ReactNode;
  children?: React.ReactNode;
  /**
   * Renders `label`/`input` inside a `<fieldset>`/`<legend>` instead of a
   * `<label>` wrapping a `RadixForm.Control asChild>`. Required for group
   * inputs (radio/checkbox groups) — `Control` calls `control.setCustomValidity()`
   * on whatever `asChild` resolves to, which throws when that's a `<ul>` rather
   * than a native form control.
   */
  asFieldset?: boolean;
  /**
   * Skips the wrapping `<Label>`/`RadixForm.Control` entirely and renders
   * `input` as-is. For an input like `CheckboxInput` that already renders
   * its own "checkbox on the left, label text to the right" markup —
   * wrapping it in a second `<Label>` above it would duplicate the text,
   * and `RadixForm.Control asChild` requires a native focusable element as
   * its direct child, which `CheckboxInput`'s wrapping `<div>` isn't.
   */
  bareInput?: boolean;
  /**
   * Renders `<Label>`/`input` directly, skipping `RadixForm.Control`'s
   * `asChild` wrapping. `Control` merges its props onto the child via Radix's
   * Slot, and for a native `<select>` that merge silently breaks the
   * controlled `value`/`onChange` binding in some browsers (the selection
   * doesn't stick) — see https://github.com/radix-ui/primitives/issues/3467.
   * Native `required`/`onInvalid` validation still works without `Control`,
   * since `Form.Root` listens for the browser's native `invalid` event at
   * the form level regardless of which element raised it.
   */
  skipControl?: boolean;
};

export function LabeledField({
  name,
  label,
  children,
  input,
  errors,
  helpText,
  asFieldset = false,
  bareInput = false,
  skipControl = false,
}: LabeledFieldProps) {
  // Always called (Rules of Hooks) even though only the skipControl branch
  // below uses it — RadixForm.Control would normally supply this id, but
  // that branch renders the input without going through Control.
  const skipControlId = useId();

  if (asFieldset) {
    return (
      <Field name={name} errors={errors}>
        <fieldset className="border-0 p-0 m-0">
          <legend className="block font-bold mb-1 p-0">{label}</legend>
          {input}
          {helpText && <p className="text-xs text-gray-500 mt-1">{helpText}</p>}
        </fieldset>
        {children}
      </Field>
    );
  }

  if (bareInput) {
    return (
      <Field name={name} errors={errors}>
        {input}
        {helpText && <p className="text-xs text-gray-500 mt-1">{helpText}</p>}
        {children}
      </Field>
    );
  }

  if (skipControl) {
    return (
      <Field name={name} errors={errors}>
        <Label htmlFor={skipControlId}>{label}</Label>
        {React.isValidElement<{ id?: string }>(input)
          ? React.cloneElement(input, { id: skipControlId })
          : input}
        {helpText && <p className="text-xs text-gray-500 mt-1">{helpText}</p>}
        {children}
      </Field>
    );
  }

  return (
    <Field name={name} errors={errors}>
      <Label>{label}</Label>
      <RadixForm.Control asChild>{input}</RadixForm.Control>
      {helpText && <p className="text-xs text-gray-500 mt-1">{helpText}</p>}
      {children}
    </Field>
  );
}

type TypedLabeledFieldProps<InputProps> = Omit<LabeledFieldProps, "input"> &
  Omit<InputProps, keyof LabeledFieldProps>;

function typedLabeledField<InputProps extends { name?: string }>(
  input: (props: InputProps) => React.ReactNode,
): React.FunctionComponent<TypedLabeledFieldProps<InputProps>> {
  return ({ name, label, helpText, errors, children, ...props }) => (
    <LabeledField
      name={name}
      label={label}
      helpText={helpText}
      errors={errors}
      input={input({ ...props, name } as unknown as InputProps)}
    >
      {children}
    </LabeledField>
  );
}

export const TextField = typedLabeledField(TextInput);
export const TextAreaField = typedLabeledField(TextAreaInput);
export const SelectField = typedLabeledField(SelectInput);

export function SubmitButton(props: ComponentProps<"button">) {
  return (
    <RadixForm.Submit asChild>
      <Button type="submit" {...props} />
    </RadixForm.Submit>
  );
}
