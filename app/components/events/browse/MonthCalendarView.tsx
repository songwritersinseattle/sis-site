import { ChevronLeftIcon, ChevronRightIcon } from "@radix-ui/react-icons";
import { useId, type ReactNode } from "react";
import { Link, useNavigation, useSearchParams } from "react-router";
import {
  MonthGrid,
  type CalendarEntry,
  type GridEntry,
} from "~/components/events/browse/MonthGrid";
import Spinner from "~/components/ui/Spinner";
import {
  addMonths,
  CALENDAR_MONTH_PATTERN,
  monthOfDate,
} from "~/lib/events/calendarMonth";

type Props<T> = {
  /** The calendar route's path, e.g. "/events". */
  calendarPath: string;
  /** The month the items are for, "YYYY-MM". */
  month: string;
  /** "YYYY-MM-DD" */
  today: string;
  /** The items on the days the month's calendar shows, in date order. */
  items: T[];
  /** How an item appears on the calendar. */
  getEntry: (item: T) => CalendarEntry;
  /** One item's card, for the popovers. */
  renderItem: (item: T) => ReactNode;
};

function monthName(month: string): string {
  return new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

/**
 * A calendar of whatever items are in one month, past or upcoming, with
 * their details in popovers. Paging navigates to `?month=…` and the route's loader supplies that month, so this
 * holds no fetching of its own.
 */
export function MonthCalendarView<T>({
  calendarPath,
  month,
  today,
  items,
  getEntry,
  renderItem,
}: Props<T>) {
  const navigation = useNavigation();
  const [searchParams] = useSearchParams();
  const headingId = useId();

  // While the next month loads, already show the month being paged to rather
  // than leaving the calendar behind the click.
  const pendingMonth = navigation.location
    ? new URLSearchParams(navigation.location.search).get("month")
    : null;
  const displayedMonth =
    pendingMonth && CALENDAR_MONTH_PATTERN.test(pendingMonth)
      ? pendingMonth
      : month;

  // The month on screen has moved on but the items are still the previous
  // one's, so the calendar would read as empty. Say so instead.
  const isLoading = displayedMonth !== month;

  const entriesByDate = new Map<string, GridEntry[]>();
  for (const item of items) {
    const entry = {
      ...getEntry(item),
      card: renderItem(item),
    };
    const list = entriesByDate.get(entry.date) ?? [];
    list.push(entry);
    entriesByDate.set(entry.date, list);
  }

  // The neighboring months' days don't count toward this one.
  const hasItemsThisMonth = [...entriesByDate.keys()].some(
    (date) => monthOfDate(date) === month,
  );

  function pageLink(offset: number, label: string, icon: ReactNode) {
    // Page within the same filters, so only the month changes.
    const params = new URLSearchParams(searchParams);
    params.set("month", addMonths(displayedMonth, offset));
    return (
      <Link
        to={`${calendarPath}?${params}`}
        aria-label={label}
        preventScrollReset
        className="inline-flex size-9 items-center justify-center rounded hover:bg-gray-200"
      >
        {icon}
      </Link>
    );
  }

  return (
    <div className="space-y-6" aria-busy={isLoading}>
      <div>
        <div className="mb-2 flex items-center justify-between">
          {pageLink(-1, "Previous month", <ChevronLeftIcon />)}
          <h2 id={headingId} aria-live="polite" className="text-xl font-bold">
            {monthName(displayedMonth)}
          </h2>
          {pageLink(1, "Next month", <ChevronRightIcon />)}
        </div>
        <div className="relative">
          <MonthGrid
            month={displayedMonth}
            today={today}
            entriesByDate={entriesByDate}
            labelledBy={headingId}
          />
          {isLoading && (
            // Covers only the grid, so the user can keep paging toward the
            // month they want.
            <output className="absolute inset-0 z-10 flex items-center justify-center gap-2 bg-gray-100/80 text-gray-700">
              <Spinner />
              <span>Loading events…</span>
            </output>
          )}
        </div>
      </div>

      {!isLoading && !hasItemsThisMonth && (
        <p className="text-gray-500">No events this month.</p>
      )}
    </div>
  );
}
