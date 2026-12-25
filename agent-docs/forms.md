# Forms: Zod + TanStack Form Pattern

This project uses a combination of **drizzle-zod**, **Zod**, and **TanStack Form** (with the `@tanstack/react-form-remix` adapter) for type-safe, validated forms that share schema between client and server.

See `app/components/SeriesAdmin/SeriesInfoForm.tsx` and `app/routes/admin/series/edit.tsx` for a complete working example.

---

## Exception: forms that submit to a client SDK

The pattern above assumes the form posts to **this app's own route action**. The login/signup/forgot-password/reset-password forms (`app/components/LoginUI.tsx`, `SignupUI.tsx`, `ForgotPasswordUI.tsx`, `ResetPasswordUI.tsx`) and the password-change form in `app/routes/my-account.tsx` are a deliberate exception: they submit directly to the **better-auth client SDK** (`authClient.signIn.email(...)`, `authClient.signUp.email(...)`, etc.), which makes its own request to `/api/auth/*` — there's no route action of ours in the loop to validate against or return `formState` from.

Because of that, these forms legitimately:

- Use plain React `useState` for field values and a client `onSubmit` handler instead of `useAppForm`/`ServerFormState` hydration.
- Use `ClientSubmitForm` and `ClientSubmitButton` from `~/components/forms/ClientSubmit` with an `onSubmit` handler, **not** React Router's `<Form method="post">` — there's no server route to post to. They keep the form from being submitted natively before hydration, which would put its fields, passwords included, in the URL. Any form with a password field and an `onSubmit` handler needs them.
- Share their scaffolding (heading, form wrapper, gold submit button with a pending-state label) via `~/components/AuthForm`, rather than the Zod-schema-driven form-options pattern described above.

If you're adding a new form that talks to an external/client SDK instead of one of this app's own route actions, follow this exception rather than forcing the `createServerValidate` pattern onto it.

---

## Key files

| File                        | Role                                                                       |
| --------------------------- | -------------------------------------------------------------------------- |
| `app/lib/field-context.ts`  | Creates TanStack Form field/form contexts via `createFormHookContexts`     |
| `app/lib/form-contexts.tsx` | Builds bound UI components and exports `useAppForm` via `createFormHook`   |
| `app/lib/zod-utils.ts`      | `jsonCodec` helper — wraps a Zod schema in a string codec for JSON columns |

---

## Pattern overview

### 1. Schema (co-located with the form component)

Derive the schema from the Drizzle table using `createInsertSchema` from `drizzle-zod`, then `.pick()` the relevant fields. For JSON columns, wrap with `jsonCodec` so values round-trip cleanly through `FormData`.

```ts
import { createInsertSchema } from "drizzle-zod";
import { jsonCodec } from "~/lib/zod-utils";

export const myFormSchema = createInsertSchema(myTable, {
  jsonColumn: jsonCodec,
}).pick({ field1: true, field2: true });
```

### 2. Form options (exported for server reuse)

```ts
import { formOptions } from "@tanstack/react-form";
import z from "zod";

export const myFormOptions = formOptions({
  defaultValues: {
    field1: "",
    field2: null,
  } as z.infer<typeof myFormSchema>,
});
```

#### Boolean fields

`schema.encode(value)` passes booleans through as-is (JS `true`/`false`), but they cross the wire as the strings `"true"`/`"false"` (via `fetcher.submit`'s `application/x-www-form-urlencoded` encoding). `createServerValidate`'s decoder (`decode-formdata`) treats every FormData value as a string by default, so a `z.boolean()` field will fail Zod validation with the wrong type unless you tell it which fields are booleans:

```ts
const validatedData = await serverValidate(formData, { booleans: ["field2"] });
```

### 3. Route action (server-side)

```ts
import {
  createServerValidate,
  ServerValidateError,
} from "@tanstack/react-form-remix";
import { ZodError } from "zod";

const serverValidate = createServerValidate({
  ...myFormOptions,
  onServerValidate: ({ value }) => {
    if (!value.field1) return "Field 1 is required";
  },
});

export async function action({ request }: Route.ActionArgs) {
  const formData = await request.formData();
  try {
    const validatedData = await serverValidate(formData);
    const parsedData = myFormSchema.parse(validatedData);
    // write parsedData to DB
  } catch (e) {
    if (e instanceof ServerValidateError) {
      return { formState: e.formState }; // returned to client for error hydration
    } else if (e instanceof ZodError) {
      throw new Error(e.message);
    } else {
      throw e;
    }
  }
  return { ok: true };
}
```

### 4. Form component (client-side)

```tsx
import { mergeForm, useStore } from "@tanstack/react-form";
import { useTransform } from "@tanstack/react-form-remix";
import { useFetcher } from "react-router";
import { useAppForm } from "~/lib/form-contexts";

export function MyForm({ record, formState }) {
  const fetcher = useFetcher();

  const form = useAppForm({
    ...myFormOptions,
    transform: useTransform(
      (baseForm) =>
        mergeForm(
          baseForm,
          formState ?? { values: myFormSchema.parse(record) },
        ),
      [formState],
    ),
    onSubmit: ({ value }) =>
      fetcher.submit(
        { ...myFormSchema.encode(value), _action: "myAction" },
        { method: "POST" },
      ),
  });

  const formErrors = useStore(form.store, (s) => s.errors);

  return (
    <form.AppForm>
      <form.Form method="post">
        <form.AppField
          name="field1"
          children={(field) => <field.TextField label="Field 1" />}
        />
        <form.AppField
          name="field2"
          children={(field) => <field.TextAreaField label="Field 2" />}
        />

        {formErrors.map((err, i) => (
          <p key={i}>{err}</p>
        ))}

        <form.SubmitButton>Save</form.SubmitButton>
      </form.Form>
    </form.AppForm>
  );
}
```

### 5. Route component

Pass `actionData?.formState` down to the form component so server validation errors hydrate back into the client form:

```tsx
export default function EditPage({
  loaderData,
  actionData,
}: Route.ComponentProps) {
  return (
    <MyForm record={loaderData.record} formState={actionData?.formState} />
  );
}
```

---

## Available bound field components

These come from `useAppForm` and are accessed as `field.ComponentName` inside `form.AppField`:

### Labeled field components

Render a `LabeledField` wrapper (label + input + optional help text). All accept `label`, `helpText`, `errors`, and any props of the underlying input.

| Component                  | Input type                                                                                                                                                                  |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `field.TextField`          | Single-line text (`<input type="text">`)                                                                                                                                    |
| `field.TextAreaField`      | Multi-line text (`<textarea>`)                                                                                                                                              |
| `field.SelectField`        | Dropdown (`<select>`), pass options via `options` prop                                                                                                                      |
| `field.RadioGroupField`    | Radio button group; pass options as `{ value: string, label: ReactNode }[]`                                                                                                 |
| `field.CheckboxGroupField` | Checkbox group; pass options as `{ value: string, label: ReactNode, disabled?: boolean }[]`                                                                                 |
| `field.CheckboxField`      | Single boolean checkbox (`<input type="checkbox">`), checkbox on the left and `label` as its own inline label to the right — same layout as one row of `CheckboxGroupField` |

`RadioGroupField` and `CheckboxGroupField` render `label` as a `<legend>` inside a `<fieldset>` (via `LabeledField`'s `asFieldset` option — see `agent-docs/ui-components.md`) instead of the usual `<label>` + `RadixForm.Control`, since a group's validity belongs to one of its inputs, not the `<ul>` wrapping them.

`CheckboxField` renders `label` a different way still (via `LabeledField`'s `bareInput` option): `CheckboxInput` already renders "checkbox + inline label" as one unit, so `LabeledField` skips wrapping it in a second `<Label>` or in `RadixForm.Control asChild` (which requires a native focusable element as its direct child — `CheckboxInput`'s wrapping `<div>` isn't one).

```tsx
<form.AppField name="bio" children={(field) => (
  <field.TextAreaField label="Bio" helpText="Keep it under 200 words." rows={4} />
)} />

<form.AppField name="freq" children={(field) => (
  <field.SelectField
    label="Frequency"
    options={[
      { value: "weekly", label: "Every week" },
      { value: "monthly", label: "Every month" },
    ]}
  />
)} />

<form.AppField name="venue" children={(field) => (
  <field.RadioGroupField
    label="Venue"
    options={[
      { value: "1", label: "Couth Buzzard" },
      { value: "2", label: "Peace of Mind Brewing" },
    ]}
  />
)} />

<form.AppField name="amenities" children={(field) => (
  <field.CheckboxGroupField
    label="Amenities"
    options={[
      { value: "parking", label: "Parking" },
      { value: "wifi", label: "WiFi" },
    ]}
  />
)} />
```

### Input-only component

Renders a bare input with no label — useful for inline layouts (e.g. selects embedded in a sentence).

| Component           | Input type                      |
| ------------------- | ------------------------------- |
| `field.SelectInput` | Dropdown (`<select>`), no label |

```tsx
<form.AppField
  name="day"
  children={(field) => <field.SelectInput options={DAYS} />}
/>
```

All bound field components wire `name`, `value`, and `onChange` automatically.

Form-level components accessed directly on `form`:

| Component           | Description                                                    |
| ------------------- | -------------------------------------------------------------- |
| `form.Form`         | Wraps `<Form>` and calls `form.handleSubmit()` on submit       |
| `form.SubmitButton` | Disables itself while submitting; shows "Saving..." by default |
| `form.Subscribe`    | Subscribes to form state slices                                |
| `form.AppField`     | Renders a field with context for bound components              |
| `form.AppForm`      | Required wrapper providing form context to all children        |

---

## Design principle

The Zod schema is the single source of truth:

- **Derived from Drizzle** — schema stays in sync with the DB automatically
- **Used for client defaults** — `z.infer<typeof schema>` types `defaultValues`
- **Used for server validation** — `serverValidate` + `schema.parse()` before DB writes
- **Handles serialization** — `schema.encode(value)` converts typed objects → `FormData` strings; `jsonCodec` handles JSON columns
