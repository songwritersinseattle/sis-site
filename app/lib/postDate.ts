/**
 * A post's date as a reader sees it: "August 25, 2013". The dates are days
 * (midnight UTC), so they're written in UTC; in the viewer's own zone an
 * evening in Seattle would show the day before.
 */
export function formatPostDate(date: Date): string {
  return date.toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}

/**
 * A post's date as the admin's date field writes it: "2013-08-25". The same
 * day `formatPostDate` shows (the date is midnight UTC).
 */
export function postDateInputValue(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Reads the admin's date field back into a post date (midnight UTC), or null
 * when it isn't a real date.
 */
export function parsePostDateInput(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(date.getTime()) || postDateInputValue(date) !== value
    ? null
    : date;
}

/**
 * Today, as a post date, in Seattle: for a post published without a date, so
 * an evening publish isn't dated tomorrow just because UTC is already there.
 */
export function todayAsPostDate(now: Date = new Date()): Date {
  const seattleDay = now.toLocaleDateString("en-CA", {
    timeZone: "America/Los_Angeles",
  });
  return new Date(`${seattleDay}T00:00:00Z`);
}
