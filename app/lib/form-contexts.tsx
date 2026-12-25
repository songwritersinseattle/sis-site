import { createFormHook, ServerFormState } from "@tanstack/react-form";
import React, { ComponentProps } from "react";
import {
  CheckboxInput,
  Form,
  LabeledField,
  LabeledFieldProps,
  RadioInput,
  SelectInput,
  SubmitButton,
  TextAreaInput,
  TextInput,
} from "~/components/forms/Forms";
import { ColorPickerField } from "~/components/forms/ColorPickerField";
import { LocationPickerField } from "~/components/forms/LocationPickerField";
import { MarkdownEditorField } from "~/components/forms/MarkdownEditorField";
import { UserPickerField } from "~/components/forms/UserPickerField";
import {
  fieldContext,
  formContext,
  useFieldContext,
  useFormContext,
} from "~/lib/field-context";

/**
 * The type of a `formState` prop for a form built from `formOptions(...)`,
 * used to hydrate server validation errors (from `createServerValidate`)
 * back into the client form via `mergeForm`. Pass the `typeof` your
 * `formOptions(...)` call — e.g. `FormStateProp<typeof myFormOptions>`.
 *
 * Replaces the repeated
 * `ServerFormState<(typeof myFormOptions)["defaultValues"], any> | undefined`
 * shape (plus the occasional `eslint-disable` for the `any`) that used to be
 * copied at every form component accepting server-validated state.
 */
export type FormStateProp<TOptions extends { defaultValues: unknown }> =
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ServerFormState<TOptions["defaultValues"], any> | undefined;

export function BoundForm({ children, ...props }: ComponentProps<typeof Form>) {
  const form = useFormContext();

  return (
    <Form
      onSubmit={(e) => {
        e.preventDefault();
        form.handleSubmit();
      }}
      {...props}
    >
      {children}
    </Form>
  );
}

export function BoundTextInput({
  type,
  ...props
}: Omit<ComponentProps<typeof TextInput>, "value" | "onChange" | "name">) {
  const field = useFieldContext<string | number | null>();
  return (
    <TextInput
      {...props}
      type={type}
      name={field.name}
      value={field.state.value == null ? "" : String(field.state.value)}
      onChange={(e) => {
        const raw = e.target.value;
        field.handleChange(
          type === "number" ? (raw === "" ? null : Number(raw)) : raw,
        );
      }}
    />
  );
}

export function BoundTextAreaInput(
  props: Omit<
    ComponentProps<typeof TextAreaInput>,
    "name" | "value" | "onChange"
  >,
) {
  const field = useFieldContext<string | null>();
  return (
    <TextAreaInput
      {...props}
      name={field.name}
      value={field.state.value ?? ""}
      onChange={(e) => field.handleChange(e.target.value)}
    />
  );
}

export function BoundSelectInput(
  props: Omit<
    ComponentProps<typeof SelectInput>,
    "value" | "onChange" | "name"
  >,
) {
  const field = useFieldContext<string>();
  return (
    <SelectInput
      {...props}
      name={field.name}
      value={field.state.value}
      onChange={(e) => field.handleChange(e.target.value)}
    />
  );
}

type BoundFieldProps<InputProps> = Omit<LabeledFieldProps, "input" | "name"> &
  Omit<InputProps, keyof LabeledFieldProps>;

function boundField<InputProps>(
  input: (props: InputProps) => React.ReactNode,
  options: {
    asFieldset?: boolean;
    bareInput?: boolean;
    skipControl?: boolean;
  } = {},
): React.FunctionComponent<BoundFieldProps<InputProps>> {
  return ({ label, helpText, errors, children, ...props }) => {
    const field = useFieldContext();
    return (
      <LabeledField
        name={field.name}
        label={label}
        helpText={helpText}
        errors={errors}
        asFieldset={options.asFieldset}
        bareInput={options.bareInput}
        skipControl={options.skipControl}
        input={input({
          ...props,
          // A bare input renders its own label (see LabeledFieldProps.bareInput)
          // rather than having LabeledField render one above it, so it needs
          // the label text passed through to it directly.
          ...(options.bareInput ? { label } : {}),
        } as unknown as InputProps)}
      >
        {children}
      </LabeledField>
    );
  };
}

type RadioGroupOption = { value: string; label: React.ReactNode };

export function BoundRadioGroupInput({
  options,
}: {
  options: RadioGroupOption[];
}) {
  const field = useFieldContext<string>();
  return (
    <ul className="list-none p-0">
      {options.map((option) => (
        <li key={option.value}>
          <RadioInput
            label={option.label}
            name={field.name}
            value={option.value}
            checked={field.state.value === option.value}
            onChange={(e) => field.handleChange(e.target.value)}
          />
        </li>
      ))}
    </ul>
  );
}

type CheckboxGroupOption = {
  value: string;
  label: React.ReactNode;
  disabled?: boolean;
};

export function BoundCheckboxGroupInput({
  options,
}: {
  options: CheckboxGroupOption[];
}) {
  const field = useFieldContext<string[]>();
  return (
    <ul className="list-none p-0">
      {options.map((option) => (
        <li key={option.value}>
          <CheckboxInput
            label={option.label}
            name={field.name}
            value={option.value}
            checked={field.state.value?.includes(option.value) ?? false}
            disabled={option.disabled}
            onChange={(e) => {
              const current = field.state.value ?? [];
              field.handleChange(
                e.target.checked
                  ? [...current, option.value]
                  : current.filter((v) => v !== option.value),
              );
            }}
          />
        </li>
      ))}
    </ul>
  );
}

export function BoundCheckboxInput({
  label,
  ...props
}: Omit<
  ComponentProps<typeof CheckboxInput>,
  "name" | "checked" | "onChange" | "type"
>) {
  const field = useFieldContext<boolean>();
  return (
    <CheckboxInput
      {...props}
      label={label}
      name={field.name}
      checked={field.state.value}
      onChange={(e) => field.handleChange(e.target.checked)}
    />
  );
}

export const BoundTextField = boundField(BoundTextInput);
export const BoundTextAreaField = boundField(BoundTextAreaInput);
export const BoundSelectField = boundField(BoundSelectInput, {
  skipControl: true,
});
export const BoundRadioGroupField = boundField(BoundRadioGroupInput, {
  asFieldset: true,
});
export const BoundCheckboxGroupField = boundField(BoundCheckboxGroupInput, {
  asFieldset: true,
});
export const BoundCheckboxField = boundField(BoundCheckboxInput, {
  bareInput: true,
});

export function BoundSubmitButton({
  submittingContent,
  ...props
}: ComponentProps<"button"> & { submittingContent?: React.ReactNode }) {
  const form = useFormContext();

  return (
    <form.Subscribe selector={(state) => [state.canSubmit, state.isSubmitting]}>
      {([canSubmit, isSubmitting]) => (
        <SubmitButton
          {...props}
          disabled={props.disabled || !canSubmit || isSubmitting}
          children={
            isSubmitting ? (submittingContent ?? "Saving...") : props.children
          }
        />
      )}
    </form.Subscribe>
  );
}

export const { useAppForm } = createFormHook({
  fieldContext,
  formContext,
  formComponents: {
    Form: BoundForm,
    SubmitButton: BoundSubmitButton,
  },
  fieldComponents: {
    TextField: BoundTextField,
    TextAreaField: BoundTextAreaField,
    SelectInput: BoundSelectInput,
    SelectField: BoundSelectField,
    RadioGroupField: BoundRadioGroupField,
    CheckboxGroupField: BoundCheckboxGroupField,
    CheckboxField: BoundCheckboxField,
    ColorPickerField,
    LocationPickerField,
    MarkdownEditorField,
    UserPickerField,
  },
});
