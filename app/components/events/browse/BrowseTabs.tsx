import { NavLink, useSearchParams } from "react-router";
import clsx from "clsx";

/** A view that can be the one shown at `basePath`. */
export type BrowseView = "upcoming" | "calendar";

/**
 * The Upcoming / Past / Calendar switcher on the events pages. The three views are separate
 * routes under `basePath`, so these are links styled like the app's other tab
 * bars (see TabTrigger). `defaultView` is the one living at `basePath` itself,
 * and is listed first. The params named in `carry` (a filter, a toggle) are
 * kept when switching views; everything else (a page, a month) is specific to
 * the view it was set on.
 */
export function BrowseTabs({
  basePath,
  defaultView = "upcoming",
  carry = [],
  only,
  preventScrollReset,
}: {
  basePath: string;
  defaultView?: BrowseView;
  carry?: string[];
  /** Leaves out the views not named, for a list with no calendar. */
  only?: (BrowseView | "past")[];
  /** For tabs partway down a page, which shouldn't jump to the top. */
  preventScrollReset?: boolean;
}) {
  const [searchParams] = useSearchParams();
  const kept = new URLSearchParams();
  for (const key of carry) {
    const value = searchParams.get(key);
    if (value) kept.set(key, value);
  }
  const search = kept.size > 0 ? `?${kept}` : "";

  const views: { view: BrowseView | "past"; label: string }[] = [
    { view: "upcoming", label: "Upcoming" },
    { view: "past", label: "Past" },
    { view: "calendar", label: "Calendar" },
  ];
  const tabs = views
    .filter(({ view }) => !only || only.includes(view))
    .sort(
      (a, b) => Number(b.view === defaultView) - Number(a.view === defaultView),
    )
    .map(({ view, label }) => {
      const isDefault = view === defaultView;
      return {
        to: isDefault ? basePath : `${basePath}/${view}`,
        label,
        end: isDefault,
      };
    });

  return (
    <nav
      aria-label="Events view"
      className="flex gap-0 border-b-2 border-black"
    >
      {tabs.map(({ to, label, end }) => (
        <NavLink
          key={to}
          to={{ pathname: to, search }}
          end={end}
          preventScrollReset={preventScrollReset}
          className={({ isActive }) =>
            clsx(
              "px-4 py-2 text-sm font-medium",
              isActive
                ? "bg-black text-white"
                : "text-gray-600 hover:text-black",
            )
          }
        >
          {label}
        </NavLink>
      ))}
    </nav>
  );
}
