import { parseRRule, recurrenceColumns } from "~/lib/events/schedule";

/**
 * The `event_series` recurrence columns for an RRULE string, so fixtures can
 * keep describing a schedule the way the schedule form does. Null means the
 * series doesn't recur.
 */
export function recurrenceColumnsFor(rrule: string | null) {
  if (rrule === null) return recurrenceColumns(null);
  const parsed = parseRRule(rrule);
  if (!parsed) throw new Error(`Not a recurrence the form can build: ${rrule}`);
  return recurrenceColumns(parsed);
}
