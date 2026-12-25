import { Noscript } from "~/components/ui/Noscript";
import { useId } from "react";
import { Form, useLocation, useSearchParams, useSubmit } from "react-router";
import {
  CATEGORY_PARAM,
  type CategoryOption,
} from "~/lib/events/categoryFilter";

/**
 * The category dropdown at the top of the Upcoming / Past / Calendar views.
 * A GET form to the current page, so the choice lives in the URL (shareable,
 * back-button friendly), works without JavaScript, and every other param the
 * page uses — the calendar's month, the other filters — is carried along.
 * Only `page` is dropped, since a new filter starts again from page 1.
 */
export function CategoryFilter({
  categories,
}: {
  categories: CategoryOption[];
}) {
  const { pathname } = useLocation();
  const [searchParams] = useSearchParams();
  const submit = useSubmit();
  const id = useId();

  // One category (or none) leaves nothing to choose between.
  if (categories.length < 2) return null;

  const requested = searchParams.get(CATEGORY_PARAM);
  const selected = categories.some((c) => c.slug === requested)
    ? requested
    : "";

  return (
    <Form method="get" action={pathname} className="flex items-center gap-2">
      {[...searchParams.entries()]
        .filter(([key]) => key !== CATEGORY_PARAM && key !== "page")
        .map(([key, value]) => (
          <input key={key} type="hidden" name={key} value={value} />
        ))}
      <label htmlFor={id} className="font-bold text-sm">
        Category
      </label>
      <select
        id={id}
        name={CATEGORY_PARAM}
        defaultValue={selected ?? ""}
        key={selected}
        onChange={(event) =>
          submit(event.currentTarget.form, { preventScrollReset: true })
        }
        className="border-2 border-black p-1.5 text-sm bg-white"
      >
        <option value="">All categories</option>
        {categories.map((category) => (
          <option key={category.slug} value={category.slug}>
            {category.name}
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
