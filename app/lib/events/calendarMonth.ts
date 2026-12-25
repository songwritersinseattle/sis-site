import { Temporal } from "@js-temporal/polyfill";

/** "YYYY-MM", the shape the events calendar uses to name a month. */
export const CALENDAR_MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

/** The month `count` months after (or, if negative, before) `month`. */
export function addMonths(month: string, count: number): string {
  const [year, monthNumber] = month.split("-").map(Number);
  const index = year * 12 + (monthNumber - 1) + count;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

/** The month a "YYYY-MM-DD" date falls in. */
export function monthOfDate(date: string): string {
  return date.slice(0, 7);
}

/**
 * The month a calendar page shows: `?month=YYYY-MM`. A missing or malformed
 * month (a stale or mistyped link) means `defaultMonth` rather than an error.
 */
export function monthFromRequest(
  request: Request,
  defaultMonth: string,
): string {
  const requested = new URL(request.url).searchParams.get("month");
  return requested && CALENDAR_MONTH_PATTERN.test(requested)
    ? requested
    : defaultMonth;
}

/**
 * `month` laid out as a calendar: Sunday-first weeks of "YYYY-MM-DD" dates,
 * the first and last filled out with days of the neighboring months.
 */
export function weeksOfMonth(month: string): string[][] {
  const first = Temporal.PlainDate.from(`${month}-01`);
  // `dayOfWeek` runs 1 (Monday) to 7 (Sunday).
  const leading = first.dayOfWeek % 7;
  const start = first.subtract({ days: leading });
  const weeks = Math.ceil((leading + first.daysInMonth) / 7);
  return Array.from({ length: weeks }, (_, week) =>
    Array.from({ length: 7 }, (_, day) =>
      start.add({ days: week * 7 + day }).toString(),
    ),
  );
}
