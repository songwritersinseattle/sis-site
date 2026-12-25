import { Noscript } from "~/components/ui/Noscript";
import { useId } from "react";
import { Form, useLocation, useSearchParams, useSubmit } from "react-router";
import { SHOW_OPTIONS, SHOW_PARAM } from "~/lib/events/showFilter";

/**
 * The all events / my events dropdown, for signed-in members. A GET form like
 * CategoryFilter beside it, carrying every other param except `page`.
 */
export function ShowFilter() {
  const { pathname } = useLocation();
  const [searchParams] = useSearchParams();
  const submit = useSubmit();
  const id = useId();

  const requested = searchParams.get(SHOW_PARAM);
  const selected =
    SHOW_OPTIONS.find((option) => option.value === requested)?.value ?? "";

  return (
    <Form method="get" action={pathname} className="flex items-center gap-2">
      {[...searchParams.entries()]
        .filter(([key]) => key !== SHOW_PARAM && key !== "page")
        .map(([key, value]) => (
          <input key={key} type="hidden" name={key} value={value} />
        ))}
      <label htmlFor={id} className="font-bold text-sm">
        Show
      </label>
      <select
        id={id}
        name={SHOW_PARAM}
        defaultValue={selected}
        key={selected}
        onChange={(event) =>
          submit(event.currentTarget.form, { preventScrollReset: true })
        }
        className="border-2 border-black p-1.5 text-sm bg-white"
      >
        {SHOW_OPTIONS.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <Noscript>
        <button type="submit" className="underline">
          Filter
        </button>
      </Noscript>
    </Form>
  );
}
