// Event/series date-only strings ("YYYY-MM-DD") and time-only strings
// ("HH:MM[:SS]") are wall-clock values in the event's own time zone (see
// `events.timeZone`), with no zone attached to the string itself. Until
// every event carries its zone through to the UI they are all Pacific, which
// is the default zone below.
export const DEFAULT_EVENT_TIME_ZONE = "America/Los_Angeles";

/**
 * "Mar 5, 2026" for a timestamp, in a fixed zone so the server and the
 * browser render the same text (a bare toLocaleDateString would differ by
 * the zone each runs in, and hydration would mismatch). Used for the dates on a
 * classified ad.
 */
export function formatShortDate(date: Date): string {
  return date.toLocaleDateString("en-US", {
    timeZone: DEFAULT_EVENT_TIME_ZONE,
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/**
 * Formats a "YYYY-MM-DD" date string as a human-readable date (e.g.
 * "Saturday, June 13, 2026").
 *
 * A calendar date has no time zone, so this builds the date at UTC midnight
 * and formats it in UTC: the same year, month and day come back out no
 * matter what zone the server or browser is running in.
 */
export function formatEventDate(
  dateStr: string,
  options: { year?: boolean; weekday?: boolean } = {},
): string {
  const { year = true, weekday = true } = options;
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
    ...(weekday ? { weekday: "long" as const } : {}),
    month: "long",
    day: "numeric",
    ...(year ? { year: "numeric" as const } : {}),
    timeZone: "UTC",
  });
}

/**
 * Formats an "HH:MM" (24-hour) time string as 12-hour time with AM/PM
 * (e.g. "7:00 PM"). This is pure string/number arithmetic — no `Date`
 * object and no timezone conversion — so it's inherently zone-safe: the
 * hour/minute we're given is already the event's wall-clock value, and
 * nothing here can shift it to another zone.
 */
export function formatEventTime(timeStr: string): string {
  const [h, m] = timeStr.split(":").map(Number);
  const period = h >= 12 ? "PM" : "AM";
  const hour = h % 12 || 12;
  return `${hour}:${String(m).padStart(2, "0")} ${period}`;
}

/** "19:00:00" as "7pm", "19:30:00" as "7:30pm", for tight spaces. */
export function formatCompactEventTime(timeStr: string): string {
  return formatEventTime(timeStr)
    .replace(":00", "")
    .replace(" ", "")
    .toLowerCase();
}

/**
 * Today's date as a "YYYY-MM-DD" string in `timeZone`, for comparing against
 * event/series date strings (which are wall-clock values in the event's
 * zone). Don't use `new Date().toISOString().slice(0, 10)` for this: that's
 * the UTC date, which rolls over at 4-5pm Pacific and would drop an evening
 * event from "upcoming" hours before it starts.
 */
export function todayInZone(
  timeZone: string = DEFAULT_EVENT_TIME_ZONE,
  now: Date = new Date(),
): string {
  // The en-CA locale formats dates as YYYY-MM-DD.
  return now.toLocaleDateString("en-CA", { timeZone });
}
