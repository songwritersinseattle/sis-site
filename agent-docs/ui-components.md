# Reusable UI Components

All components live in `app/components/`. The directory contains both flat files (`Foo.tsx`) and subdirectories (`Foo/index.tsx`) — check both before creating something new.

---

## Box (`app/components/Box.tsx`)

A styled container `<div>` with four visual variants.

```tsx
import { Box } from "~/components/Box";

<Box>Default — black 2px border, white background</Box>
<Box variant="secondary">Muted — gray border, gray-100 background</Box>
<Box variant="danger">Danger — red-600 2px border, white background</Box>
<Box variant="warning">Warning — yellow-500 2px border, yellow-50 background</Box>
```

All `<div>` props are forwarded. `className` is merged (appended after variant classes).

---

## Button (`app/components/Button.tsx`)

A styled `<button>` — dark pill shape, full button semantics.

```tsx
import { Button } from "~/components/Button";

<Button onClick={...}>Click me</Button>
<Button disabled>Can't click</Button>
```

All `<button>` props forwarded. Applies `disabled:opacity-50 disabled:cursor-not-allowed` automatically. `className` is merged.

`ButtonLink` (same file, `~/components/ui/Button`) is the same look on a react-router `<Link>`, for an action that goes to another page ("Post an ad", "Edit your ad"). It takes the same `size` and `variant`. Use `Button` for something that submits or acts in place, and `TextLink` for a link that should read as a link.

A page's main action goes in the upper right, level with its heading or breadcrumb trail.

---

## Forms (`app/components/Forms.tsx`)

Built on **Radix UI Form** primitives. Use these for plain (non-TanStack) forms, or as the underlying layer that TanStack Form's bound components wrap. See `agent-docs/forms.md` for the TanStack Form pattern.

### Primitive components

| Component       | Description                                                            |
| --------------- | ---------------------------------------------------------------------- |
| `Form`          | Thin wrapper around `RadixForm.Form`                                   |
| `Field`         | `RadixForm.Field` with bottom margin and optional `errors` display     |
| `Label`         | `RadixForm.Label` — bold, block-level                                  |
| `TextInput`     | `<input type="text">` — full-width, black 2px border                   |
| `TextAreaInput` | `<textarea>` — full-width, black 2px border                            |
| `SelectInput`   | `<select>` — black 2px border; options passed as `options` prop        |
| `RadioInput`    | `<input type="radio">` with an inline label; generates its own `id`    |
| `CheckboxInput` | `<input type="checkbox">` with an inline label; generates its own `id` |
| `SubmitButton`  | `RadixForm.Submit` wrapping `Button`                                   |

`SelectInput` takes an `options` prop (array of `{ value: string, label: ReactNode }`) rather than children:

```tsx
<SelectInput
  name="freq"
  value={freq}
  onChange={(e) => setFreq(e.target.value)}
  options={[
    { value: "weekly", label: "Every week" },
    { value: "monthly", label: "Every month" },
  ]}
/>
```

### Composite components

**`LabeledField`** — the standard field layout: label above, Radix control wrapper around the input, optional `helpText` below the input, optional error messages, and optional extra `children` at the bottom.

```tsx
<LabeledField
  name="email"
  label="Email address"
  input={<TextInput name="email" />}
  helpText="We'll never share your email."
  errors={["Must be a valid email"]}
/>
```

**`TextField` / `TextAreaField` / `SelectField`** — convenience wrappers that compose `LabeledField` with a specific input. Accept all props of their underlying input plus `name`, `label`, `helpText`, `errors`, and `children`.

```tsx
<TextField name="title" label="Title" required />
<TextAreaField name="bio" label="Bio" rows={4} />
<SelectField
  name="freq"
  label="Frequency"
  options={[
    { value: "weekly", label: "Every week" },
    { value: "monthly", label: "Every month" },
  ]}
/>
```

`LabeledField` also takes an `asFieldset` boolean. When true, it renders `label`/`input` inside a `<fieldset>`/`<legend>` instead of a `<label>` wrapping `RadixForm.Control asChild>`. Group inputs (a list of radios/checkboxes) need this — `Control` calls `control.setCustomValidity()` on whatever `asChild` resolves to, which throws if that's a `<ul>` rather than a native form control.

For radio/checkbox groups, use the TanStack Form bound components `RadioGroupField` / `CheckboxGroupField` (see `agent-docs/forms.md`), which set `asFieldset` for you.

`LabeledField` also takes a `bareInput` boolean. When true, it skips the wrapping `<Label>`/`RadixForm.Control` entirely and renders `input` as-is — for an input like `CheckboxInput` that already renders its own "checkbox on the left, label text to the right" markup, so a second `<Label>` above it would duplicate the text (and `RadixForm.Control asChild` requires a native focusable element as its direct child, which `CheckboxInput`'s wrapping `<div>` isn't). The bound `CheckboxField` (see `agent-docs/forms.md`) sets `bareInput` for you.

---

## CategoryFieldInputs (`app/components/CategoryFieldInputs.tsx`)

Inputs for an event category's admin-defined custom fields (text or textarea
per field), keyed by field slug. Controlled: pass the current
`Record<string, string | null>` value and an `onChange` that receives the next
record; an emptied input stores `null`. Used inside a TanStack Form
`customFields` field by `EventInfoForm`.

```tsx
import { CategoryFieldInputs } from "~/components/CategoryFieldInputs";

<form.AppField
  name="customFields"
  children={(field) => (
    <CategoryFieldInputs
      fields={categoryFields}
      value={field.state.value}
      onChange={field.handleChange}
    />
  )}
/>;
```

---

## DataTable (`app/components/ui/DataTable/`)

A reusable, sortable/filterable/paginatable table built on `@tanstack/react-table` v9:

- `tableFactory.ts` — the shared `createTableHook` factory (`useAppTable`, `createAppColumnHelper`). Features registered: sorting, column/global filtering, pagination _state_ (not the row-slicing `paginatedRowModel` — see the comment there), and a `columnMeta` type slot (`DataTableColumnMeta`, see `columnFilterTypes.ts`) so any column def can carry a `meta.filter` config. Every table in the app should share this one factory rather than creating a second one.
- `DataTable.tsx` — renders a `useAppTable` instance as a `<table>` styled to match the admin section's existing plain-table look (`border-collapse`, `border-b-2 border-black` header rule, `overflow-x-auto` wrapper). Sortable columns get a clickable header with a sort-direction indicator. If any column's def sets `meta.filter`, a "Filters" toggle button (funnel icon, `app/components/icons/FunnelIcon.tsx`) renders above the table — its label picks up a `(N)` count from `table.state.columnFilters.length` once any are active. The filter row itself is hidden until that button is clicked; collapsing it again only hides the controls; active filters keep applying. No extra markup needed from the caller beyond setting `meta.filter`.
- `columnFilterTypes.ts` / `ColumnFilterControls.tsx` — per-column filters, typed by data shape rather than one free-text box per table. Set `meta: { filter: {...} }` on a column def with one of four `ColumnFilterConfig` variants:
  - `"text"` — debounced input, value `string`.
  - `"select"` — single-value `<select>`, value `string`. Prepends a built-in blank `allLabel` ("All") option that clears the filter, unless `clearable: false` — use that when "unset" isn't its own meaningful state (e.g. a column whose loader default isn't "no filter"; put an explicit "show everything" value in `options` instead, and the control falls back to `options[0]` when nothing's selected yet). See `admin/users.tsx`'s `status` column for a real example (defaults to "active", offers an explicit `"all"` option).
  - `"multiSelect"` — value `string[]`. Renders as a compact trigger button (its own summary: placeholder / one label / "N selected") that opens a Radix `Popover` checklist — not a native `<select multiple>`, which reads as more "pick one of these" than "narrow by any of these" for most people.
  - `"dateRange"` — value `{ from?: string; to?: string }`. Also a compact trigger + popover, with the two `<input type="date">`s stacked (From above To) rather than side by side, so it doesn't eat two date-picker-widths of row space.
  - `"select"`/`"multiSelect"`/`"dateRange"` all take an optional `label` for the control's accessible name — none of them has a visible label of its own. `ColumnFilterControls.tsx` renders whichever control a column's config calls for, bound to that column's own filter state (`column.getFilterValue()`/`setFilterValue()`) — same state TanStack's `columnFilteringFeature` already provides, so it composes with client-side filtering for free. The `multiSelect`/`dateRange` popovers share a small `FilterPopover` trigger-button-plus-content shell defined in the same file.
- `columnFilterParams.ts` — the encode/decode contract for representing a column filter's value as one `?f_<columnId>=` URL param: `string` round-trips as-is, `string[]` joins/splits on `,`, `{from,to}` joins/splits on `..`. `useUrlTableState` uses `encodeColumnFilterValue` on the client; a server-side table's loader uses `getColumnFilterParam`/`getColumnFilterListParam`/`getColumnFilterRangeParam` to decode — see `app/routes/admin/users.tsx`.
- `GlobalFilterInput.tsx` — a debounced (250ms default) search box bound to a table's global filter state, via the shared `useDebouncedCommittedValue` hook (`app/lib/useDebouncedCommittedValue.ts` — reuse it for any other debounced-and-committed input, e.g. the "text" column filter above uses it too). Optional — a table whose columns each have their own filter (like `admin/users.tsx`) may not need this at all; keep it for a table that still wants one free-text box searching across several columns/joins at once.
- `PaginationControls.tsx` — Previous/Next buttons, a "X–Y of N" summary, and an optional rows-per-page `<select>`.
- `useUrlTableState.ts` — for a table whose _loader_ does the real sorting/filtering/pagination (`manualSorting`/`manualFiltering`/`manualPagination: true` — see `client-vs-server` in the `@tanstack/table-core` intent skills), wires `onSortingChange`/`onGlobalFilterChange`/`onColumnFiltersChange`/`onPaginationChange` to `useSearchParams` so those interactions become real navigations the loader re-runs on. `globalFilter` is optional (defaults to `""`) for a table with no `GlobalFilterInput`. Only single-column sorting; column filters have no such limit, each gets its own `?f_<columnId>=`.

### Client-side (small tables — data fits in one response)

```tsx
import { DataTable } from "~/components/ui/DataTable/DataTable";
import { GlobalFilterInput } from "~/components/ui/DataTable/GlobalFilterInput";
import {
  createAppColumnHelper,
  useAppTable,
} from "~/components/ui/DataTable/tableFactory";

type Person = { id: string; name: string; email: string };
const columnHelper = createAppColumnHelper<Person>();

function People({ people }: { people: Person[] }) {
  const columns = useMemo(
    () =>
      columnHelper.columns([
        columnHelper.accessor("name", { header: "Name" }),
        columnHelper.accessor("email", { header: "Email" }),
      ]),
    [],
  );
  const table = useAppTable({ data: people, columns });

  return (
    <>
      <GlobalFilterInput table={table} aria-label="Search people" />
      <DataTable table={table} />
    </>
  );
}
```

Wrap `columnHelper.columns([...])` around the array (not a bare array literal) — it's what preserves each column's individual value type; a bare array widens every column to a common supertype and breaks inference. Columns that read component state (e.g. a selection checkbox) should go in a `useMemo` with that state as a dependency, since `useAppTable`'s model recomputes when the `columns` reference changes.

### Server-side (thousands of rows — loader does the work)

```tsx
import { and, asc, desc, eq, ilike } from "drizzle-orm";
import { DataTable } from "~/components/ui/DataTable/DataTable";
import { getColumnFilterParam } from "~/components/ui/DataTable/columnFilterParams";
import { PaginationControls } from "~/components/ui/DataTable/PaginationControls";
import {
  createAppColumnHelper,
  useAppTable,
} from "~/components/ui/DataTable/tableFactory";
import { useUrlTableState } from "~/components/ui/DataTable/useUrlTableState";

// loader: parse ?sort=/?dir=/?page=/?pageSize=/?f_<columnId>= from
// `request.url` — map `sort` through an allow-list object keyed by column id
// (never interpolate the param into `orderBy` directly; same for a select
// column filter's value and whatever DB condition it maps to), decode each
// column filter with `getColumnFilterParam`/List/Range from
// `columnFilterParams.ts` matching its `ColumnFilterConfig` type, run one
// `db.$count(...)` for the total and one
// `.where(and(...)).orderBy().limit().offset()` for the page, and return
// { rows, totalCount, sort, dir, columnFilters, pageIndex, pageSize }
// (`columnFilters` echoes back only the filters that actually validated, in
// TanStack's `{ id, value }[]` shape — plus any that have a non-"unset"
// default, like admin/users.tsx's `status`, which is always present). See
// app/routes/admin/users.tsx for the full loader.

function People({ loaderData }: Route.ComponentProps) {
  const { rows, totalCount, sort, dir, columnFilters, pageIndex, pageSize } =
    loaderData;
  const columns = useMemo(
    () =>
      columnHelper.columns([
        columnHelper.accessor("name", {
          header: "Name",
          meta: { filter: { type: "text", placeholder: "Filter name…" } },
        }),
        // ...
      ]),
    [],
  );

  const sorting = useMemo(
    () => [{ id: sort, desc: dir === "desc" }],
    [sort, dir],
  );
  const pagination = useMemo(
    () => ({ pageIndex, pageSize }),
    [pageIndex, pageSize],
  );
  const { onSortingChange, onColumnFiltersChange, onPaginationChange } =
    useUrlTableState({
      sorting,
      columnFilters,
      pagination,
      defaultPageSize: 25,
    });

  const table = useAppTable({
    data: rows,
    columns,
    manualSorting: true,
    manualFiltering: true,
    manualPagination: true,
    enableMultiSort: false,
    rowCount: totalCount,
    state: { sorting, columnFilters, pagination },
    onSortingChange,
    onColumnFiltersChange,
    onPaginationChange,
  });

  return (
    <>
      <DataTable table={table} />
      <PaginationControls table={table} pageSizeOptions={[10, 25, 50, 100]} />
    </>
  );
}
```

A column not backed by a real, indexable DB expression (e.g. one computed by joining a many-to-many table client-side, the way `admin/users.tsx`'s `roles` column is) should set `enableSorting: false` rather than pretending the server can sort by it — a `"multiSelect"`/`"text"` column filter (a subquery/join) covers the same need without a separate global search box.

See `app/routes/admin/users.tsx` for a full example of both the loader and the component side: a display column with per-row and select-all checkboxes (scoped to the current page once paginated), a page-size selector wired to an allow-listed `?pageSize=`, and all four column filter types (`"text"` on name/email, `"multiSelect"` on roles against a subquery, `"select"` on status — non-clearable, defaulting to "active" — and emailVerified against an allow-listed value→DB-condition map, `"dateRange"` on createdAt).

---

## Spinner (`app/components/Spinner.tsx`)

A CSS-animated loading indicator. Uses a CSS module (`Spinner.module.css`) and a `--spinner-size` custom property.

```tsx
import Spinner from "~/components/Spinner";

<Spinner />              // defaults to 1rlh
<Spinner size="2rem" />  // any CSS length
```

Default export (not named).

---

## Breadcrumbs (`app/components/ui/Breadcrumbs.tsx`)

The trail at the top of a page that's below its section's root: where it sits, and the way back up. Use it instead of a one-off "← Back to X" link.

```tsx
import { Breadcrumbs } from "~/components/ui/Breadcrumbs";

<Breadcrumbs
  items={[
    { label: "Classifieds", to: "/classifieds" },
    { label: ad.title, to: `/classifieds/${ad.id}` },
    { label: "Edit" },
  ]}
/>;
```

- The last item is the current page: plain text with `aria-current="page"`, and never a link. Every earlier item takes a `to`.
- Start at the section's own page, not "Home" (the site navigation is already there). The section's root page has no trail.
- A long label is truncated with an ellipsis rather than wrapping the trail.

## Typography (`app/components/Typography.tsx`)

Heading components with consistent serif/bold styling. Renders the correct semantic `<h1>`–`<h6>` tag.

```tsx
import { Heading, Heading1, Heading2, Heading3 } from "~/components/Typography";

<Heading1>Page title</Heading1>   // → <h1>, text-3xl
<Heading2>Section</Heading2>      // → <h2>, text-2xl
<Heading3>Subsection</Heading3>   // → <h3>, text-xl
<Heading4>Minor</Heading4>        // → <h4>, text-lg
```

`Heading5` and `Heading6` exist but have no size override (inherit from Tailwind base). All accept standard `<h*>` props; `className` is merged.

Use the numbered aliases (`Heading1`, `Heading2`, …) rather than `<Heading level={n}>` for brevity.
