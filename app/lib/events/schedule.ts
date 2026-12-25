import { Temporal } from "@js-temporal/polyfill";
import { RRuleTemporal } from "rrule-temporal";
import { toText } from "rrule-temporal/totext";
import type { eventSeries, events } from "~/lib/db/schema";
import { DEFAULT_EVENT_TIME_ZONE, todayInZone } from "~/lib/dateFormat";
import { eventLocalSchedule } from "~/lib/events/eventTime";

// A series' recurrence is a pattern over *dates* ("the 2nd Saturday"); the
// time of day is a separate wall-clock `startTime` applied in the series'
// zone (see eventTime.ts). So the rule is evaluated on bare UTC dates, and
// the zone only matters for what "today" is. That keeps "7pm" at 7pm local
// across DST for free, and keeps an UNTIL date inclusive: evaluating the rule
// at local midnight in the series' zone (rrule-temporal's TZID) would put
// that midnight after an `UNTIL=YYYYMMDDT000000Z` instant for any zone west
// of UTC and silently drop the last occurrence.

/**
 * Midnight UTC on today's date *in the series' zone*. Rules are evaluated on
 * bare dates in UTC (so an UNTIL date stays inclusive), but "today" has to be
 * the local date or, in the evening, a series' occurrence today would be
 * skipped once UTC has rolled over.
 */
function startOfTodayInUtc(timeZone: string): Temporal.ZonedDateTime {
  return Temporal.PlainDate.from(todayInZone(timeZone)).toZonedDateTime("UTC");
}

function buildRule(
  rrule: string,
  timeZone: string = DEFAULT_EVENT_TIME_ZONE,
): RRuleTemporal<Temporal.ZonedDateTime> {
  // Accept a bare RRULE string (no DTSTART) or a full ICS snippet.
  const hasLine = rrule.includes("\n") || rrule.startsWith("DTSTART");
  if (hasLine) {
    return new RRuleTemporal({ rruleString: rrule, temporal: Temporal });
  }
  // Bare RRULE — supply today as dtstart so the rule can be evaluated.
  const todayUtc = startOfTodayInUtc(timeZone);
  return new RRuleTemporal({
    rruleString: rrule,
    dtstart: todayUtc,
    temporal: Temporal,
  });
}

/**
 * Ensures a DTSTART line is present, anchoring a bare RRULE to today the same
 * way buildRule does. Passed to toText as a string rather than a built
 * RRuleTemporal instance — toText's exported type isn't generic over the
 * `temporal` option (github.com/ggaabe/rrule-temporal), so an instance built
 * with `temporal: Temporal` doesn't type-check there, while a string input
 * (which toText parses the same way internally) does.
 */
function withDtstartLine(rrule: string): string {
  if (rrule.includes("\n") || rrule.startsWith("DTSTART")) return rrule;
  const todayUtc = startOfTodayInUtc(DEFAULT_EVENT_TIME_ZONE);
  const dtstart = todayUtc.toPlainDate().toString().replaceAll("-", "");
  return `DTSTART:${dtstart}T000000Z\nRRULE:${rrule}`;
}

/** Human-readable description: "every month on the 2nd Saturday" */
export function describeRRule(rrule: string): string {
  try {
    return toText(withDtstartLine(rrule));
  } catch {
    return rrule;
  }
}

// getUpcomingDates results only change once the current day rolls over, but
// walking an RRuleTemporal (backed by @js-temporal/polyfill) is expensive —
// expensive enough that recomputing it for every series on every request to
// a request dominated that request's latency. Cache by
// (today's local date, rrule, count) — the date is in the key so a new day
// (or a different zone's day) never reads a stale entry; a warm Lambda
// container reuses this across requests, so most calls become a Map lookup.
const MAX_CACHED_UPCOMING_DATES = 500;
const upcomingDatesCache = new Map<string, string[]>();

function computeUpcomingDates(
  rrule: string,
  count: number,
  todayUtc: Temporal.ZonedDateTime,
  timeZone: string,
): string[] {
  try {
    const rule = buildRule(rrule, timeZone);
    const results: string[] = [];
    let cursor: Temporal.ZonedDateTime = todayUtc;
    let inclusive = true;
    for (let i = 0; i < count; i++) {
      const next = rule.next(cursor, inclusive);
      if (!next) break;
      results.push(next.toPlainDate().toString());
      cursor = next;
      inclusive = false;
    }
    return results;
  } catch {
    return [];
  }
}

/**
 * Next `count` occurrence dates (as "YYYY-MM-DD" strings) from today, where
 * "today" is the date in `timeZone` (the series' zone).
 * Walks forward via `next()` rather than `all()` with an iteration cap, since
 * a rule anchored to an old DTSTART (interval > 1) can have thousands of past
 * occurrences to skip before reaching today — a fixed cap would silently
 * truncate the result to fewer than `count` dates (or none at all).
 */
export function getUpcomingDates(
  rrule: string,
  count: number,
  timeZone: string = DEFAULT_EVENT_TIME_ZONE,
): string[] {
  const todayUtc = startOfTodayInUtc(timeZone);
  const todayKey = todayUtc.toPlainDate().toString();

  const cacheKey = `${todayKey} ${count} ${rrule}`;
  const cached = upcomingDatesCache.get(cacheKey);
  if (cached) return cached;

  const result = computeUpcomingDates(rrule, count, todayUtc, timeZone);
  if (upcomingDatesCache.size >= MAX_CACHED_UPCOMING_DATES) {
    upcomingDatesCache.clear();
  }
  upcomingDatesCache.set(cacheKey, result);
  return result;
}

export type ParsedRRule = {
  freq: "weekly" | "monthly";
  day: string; // two-letter day code, e.g. "SA"
  ordinal: number; // 1–4 or -1 (last); meaningful only for monthly
  interval: number; // every N weeks/months; 1 means "every" week/month
  until?: string; // YYYY-MM-DD end date, inclusive
  // YYYY-MM-DD anchor date fixing which weeks/months are "in phase" for
  // interval > 1. Only meaningful (and only emitted into the RRULE string
  // as a DTSTART) when interval > 1 — see buildRule's comment on why a
  // bare RRULE can't safely use INTERVAL.
  anchorDate?: string;
};

/** Build an RRULE string from structured fields. Inverse of parseRRule. */
export function buildRRule(values: ParsedRRule): string {
  let rule: string;
  if (values.freq === "weekly") {
    rule = `FREQ=WEEKLY;BYDAY=${values.day}`;
  } else {
    rule = `FREQ=MONTHLY;BYDAY=${values.ordinal}${values.day}`;
  }
  if (values.interval > 1) {
    rule += `;INTERVAL=${values.interval}`;
  }
  if (values.until) {
    rule += `;UNTIL=${values.until.replace(/-/g, "")}T000000Z`;
  }
  if (values.interval > 1) {
    if (!values.anchorDate) {
      throw new Error("anchorDate is required when interval > 1");
    }
    const dtstart = `DTSTART:${values.anchorDate.replace(/-/g, "")}T000000Z`;
    return `${dtstart}\nRRULE:${rule}`;
  }
  return rule;
}

/**
 * Parse a RRULE string into structured fields using rrule-temporal.
 * Returns null if the rule can't be represented as a simple weekly or
 * monthly-by-weekday pattern (e.g. has BYMONTHDAY, BYSETPOS, etc.).
 */
export function parseRRule(rrule: string): ParsedRRule | null {
  try {
    const opts = buildRule(rrule).options();
    const byDay: string[] = opts.byDay ?? [];
    if (byDay.length !== 1) return null;

    const until = opts.until ? opts.until.toPlainDate().toString() : undefined;
    const interval = opts.interval ?? 1;
    const anchorDate =
      interval > 1 ? opts.dtstart.toPlainDate().toString() : undefined;

    if (opts.freq === "WEEKLY" && /^[A-Z]{2}$/.test(byDay[0])) {
      return {
        freq: "weekly",
        day: byDay[0],
        ordinal: 1,
        interval,
        until,
        anchorDate,
      };
    }

    if (opts.freq === "MONTHLY") {
      const match = byDay[0].match(/^(-?\d+)([A-Z]{2})$/);
      if (!match) return null;
      const ordinal = Number(match[1]);
      if (![1, 2, 3, 4, -1].includes(ordinal)) return null;
      return {
        freq: "monthly",
        day: match[2],
        ordinal,
        interval,
        until,
        anchorDate,
      };
    }

    return null;
  } catch {
    return null;
  }
}

type RecurrenceColumns = Pick<
  typeof eventSeries.$inferSelect,
  | "recurrenceFreq"
  | "recurrenceWeekday"
  | "recurrenceOrdinal"
  | "recurrenceInterval"
  | "recurrenceAnchorDate"
  | "recurrenceUntil"
>;

/** A series' recurrence from its columns; null when it doesn't recur. */
export function seriesRecurrence(
  series: RecurrenceColumns,
): ParsedRRule | null {
  if (!series.recurrenceFreq || !series.recurrenceWeekday) return null;
  return {
    freq: series.recurrenceFreq,
    day: series.recurrenceWeekday,
    ordinal: series.recurrenceOrdinal ?? 1,
    interval: series.recurrenceInterval,
    until: series.recurrenceUntil ?? undefined,
    anchorDate: series.recurrenceAnchorDate ?? undefined,
  };
}

/**
 * The RRULE string rrule-temporal evaluates for a series, built from its
 * columns on demand; null when it doesn't recur. Never stored.
 */
export function seriesRRule(series: RecurrenceColumns): string | null {
  const recurrence = seriesRecurrence(series);
  return recurrence ? buildRRule(recurrence) : null;
}

/** The recurrence columns for a recurrence (all unset for null). */
export function recurrenceColumns(
  recurrence: ParsedRRule | null,
): RecurrenceColumns {
  if (!recurrence) {
    return {
      recurrenceFreq: null,
      recurrenceWeekday: null,
      recurrenceOrdinal: null,
      recurrenceInterval: 1,
      recurrenceAnchorDate: null,
      recurrenceUntil: null,
    };
  }
  return {
    recurrenceFreq: recurrence.freq,
    recurrenceWeekday: recurrence.day,
    recurrenceOrdinal:
      recurrence.freq === "monthly" ? recurrence.ordinal : null,
    recurrenceInterval: recurrence.interval,
    recurrenceAnchorDate:
      recurrence.interval > 1 ? (recurrence.anchorDate ?? null) : null,
    recurrenceUntil: recurrence.until ?? null,
  };
}

/**
 * Returns true if the given YYYY-MM-DD date is a valid occurrence of the rule.
 * For bare RRULE strings (no DTSTART), anchors 2 months before the target so
 * the (irrelevant, since interval is always 1 for bare rules) DTSTART sits
 * safely before whatever date is being checked, past or future.
 */
export function isRRuleOccurrence(rrule: string, date: string): boolean {
  try {
    const targetDate = Temporal.PlainDate.from(date);
    const hasLine = rrule.includes("\n") || rrule.startsWith("DTSTART");
    const rule = hasLine
      ? new RRuleTemporal({ rruleString: rrule, temporal: Temporal })
      : new RRuleTemporal({
          rruleString: rrule,
          dtstart: targetDate.subtract({ months: 2 }).toZonedDateTime("UTC"),
          temporal: Temporal,
        });
    return rule.occursOn(targetDate);
  } catch {
    return false;
  }
}

type EventSchedule = Pick<
  typeof events.$inferSelect,
  "startsAt" | "endsAt" | "timeZone"
>;

export type EffectiveEvent = {
  originalDate: string;
  date: string;
  status: "scheduled" | "cancelled" | "rescheduled";
  eventId: number | null;
};

export type MergedOccurrence<E> = {
  // Stable rrule-projected identity for the occurrence.
  originalDate: string;
  // Effective date to show/act on — differs from originalDate once rescheduled.
  date: string;
  event: E | null;
};

/**
 * The one merge of RRULE-projected date strings with materialized event
 * rows. An occurrence's identity is its originalDate; a matching event row
 * supplies the effective date. Cancelled rows are KEPT (with their event
 * attached) — callers decide whether to drop them: public surfaces
 * (resolveUpcomingSeriesDates) drop cancelled occurrences, while the admin
 * schedule view (mergeScheduleWithEvents) shows them with their status.
 */
export function mergeOccurrencesWithEvents<
  E extends Pick<typeof events.$inferSelect, "originalDate"> & EventSchedule,
>(dateStrings: string[], eventRows: E[]): MergedOccurrence<E>[] {
  const byOriginalDate = new Map(eventRows.map((e) => [e.originalDate, e]));
  return dateStrings.map((originalDate) => {
    const event = byOriginalDate.get(originalDate) ?? null;
    return {
      originalDate,
      date: event ? eventLocalSchedule(event).date : originalDate,
      event,
    };
  });
}

/**
 * Admin-facing view of the next `count` occurrences: every occurrence is
 * returned — cancelled and rescheduled ones carry their status so the
 * schedule table can display and act on them.
 */
export function mergeScheduleWithEvents(
  rrule: string,
  eventRows: (Pick<
    typeof events.$inferSelect,
    "id" | "originalDate" | "status"
  > &
    EventSchedule)[],
  count: number,
  timeZone: string = DEFAULT_EVENT_TIME_ZONE,
): EffectiveEvent[] {
  return mergeOccurrencesWithEvents(
    getUpcomingDates(rrule, count, timeZone),
    eventRows,
  ).map(({ originalDate, date, event }) => ({
    originalDate,
    date,
    status: event?.status ?? "scheduled",
    eventId: event?.id ?? null,
  }));
}

/**
 * mergeScheduleWithEvents, plus any materialized event row that falls
 * outside the RRULE's own projected dates (e.g. a one-off event added
 * before an UNTIL date existed, or a series with no rrule at all — every
 * event is "orphaned" then). Used wherever an admin needs the fuller set of
 * a series' upcoming dates, not just what the current rrule would predict on
 * its own.
 */
export function upcomingScheduleWithOrphans(
  rrule: string | null,
  eventRows: (Pick<
    typeof events.$inferSelect,
    "id" | "originalDate" | "status"
  > &
    EventSchedule)[],
  today: string,
  count = 12,
  timeZone: string = DEFAULT_EVENT_TIME_ZONE,
): EffectiveEvent[] {
  const rruleUpcoming = rrule
    ? mergeScheduleWithEvents(rrule, eventRows, count, timeZone)
    : [];
  const rruleDates = new Set(rruleUpcoming.map((e) => e.originalDate));
  const orphaned: EffectiveEvent[] = eventRows
    .map((e) => ({ ...e, date: eventLocalSchedule(e).date }))
    .filter(
      (e) =>
        e.date >= today &&
        e.status !== "cancelled" &&
        !rruleDates.has(e.originalDate),
    )
    .map((e) => ({
      originalDate: e.originalDate,
      date: e.date,
      status: e.status,
      eventId: e.id,
    }));
  return [...rruleUpcoming, ...orphaned].sort((a, b) =>
    a.date.localeCompare(b.date),
  );
}
