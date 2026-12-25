import type { ReactNode } from "react";
import {
  BrowseTabs,
  type BrowseView,
} from "~/components/events/browse/BrowseTabs";
import { EventsToolbar } from "~/components/events/browse/EventsToolbar";
import {
  CATEGORY_PARAM,
  type CategoryOption,
} from "~/lib/events/categoryFilter";

/**
 * The frame around the Upcoming / Past / Calendar views: heading, the view
 * switcher, filters, the active view, and a footer. Each view is a child route with
 * its own loader and renders into `children` (an `<Outlet />`).
 */
export function BrowseFrame({
  heading,
  basePath,
  defaultView,
  carryParams = [],
  categories = [],
  filters,
  actions,
  footer,
  children,
}: {
  heading: string;
  basePath: string;
  /** The view shown at `basePath` itself; "upcoming" unless said otherwise. */
  defaultView?: BrowseView;
  /** Params kept when switching views, besides the category filter. */
  carryParams?: string[];
  /** Categories to offer in the filter; hidden when there's nothing to choose between. */
  categories?: CategoryOption[];
  /**
   * Further filters for the page, shown beside the
   * category dropdown. Their params also need to be in `carryParams`.
   */
  filters?: ReactNode;
  /** Page-specific buttons, at the right end of the filter row. */
  actions?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="space-y-6">
      <h1 className="font-serif text-3xl font-bold">{heading}</h1>
      <BrowseTabs
        basePath={basePath}
        defaultView={defaultView}
        carry={[CATEGORY_PARAM, ...carryParams]}
      />
      <EventsToolbar
        categories={categories}
        filters={filters}
        filterParams={carryParams}
        actions={actions}
      />
      {children}
      {footer}
    </div>
  );
}
