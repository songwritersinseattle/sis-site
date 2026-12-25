import { Noscript } from "~/components/ui/Noscript";
import type { ReactNode } from "react";
import { useSearchParams } from "react-router";
import { CategoryFilter } from "~/components/events/browse/CategoryFilter";
import { FilterPopover } from "~/components/events/browse/FilterPopover";
import {
  CATEGORY_PARAM,
  type CategoryOption,
} from "~/lib/events/categoryFilter";

/**
 * The row above an events view: the category filter and any further ones
 * (behind a Filter button on narrow screens), with buttons at the right end.
 */
export function EventsToolbar({
  categories = [],
  filters,
  filterParams = [],
  actions,
}: {
  /** Categories to offer in the filter; hidden when there's nothing to choose between. */
  categories?: CategoryOption[];
  /** Further filters, shown beside the category dropdown. */
  filters?: ReactNode;
  /** The URL params of those further filters. */
  filterParams?: string[];
  actions?: ReactNode;
}) {
  const [searchParams] = useSearchParams();
  const hasFilters = categories.length >= 2 || Boolean(filters);
  if (!hasFilters && !actions) return null;

  const controls = (
    <>
      <CategoryFilter categories={categories} />
      {filters}
    </>
  );

  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      {hasFilters && (
        <>
          <div className="hidden flex-wrap items-center gap-x-6 gap-y-3 md:flex">
            {controls}
          </div>
          <div className="md:hidden">
            <FilterPopover
              activeCount={
                [CATEGORY_PARAM, ...filterParams].filter((param) =>
                  searchParams.get(param),
                ).length
              }
            >
              {controls}
            </FilterPopover>
          </div>
          {/* The popover needs JavaScript; the dropdowns don't. */}
          <Noscript>
            <div className="flex flex-wrap gap-3 md:hidden">{controls}</div>
          </Noscript>
        </>
      )}
      {actions && <div className="ml-auto">{actions}</div>}
    </div>
  );
}
