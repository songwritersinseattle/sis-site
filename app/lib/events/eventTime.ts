import { Temporal } from "@js-temporal/polyfill";
import { DEFAULT_EVENT_TIME_ZONE } from "~/lib/dateFormat";

export { DEFAULT_EVENT_TIME_ZONE };

/**
 * Resolves a wall-clock date ("YYYY-MM-DD") and time ("HH:MM[:SS]") in
 * `timeZone` to the instant it names.
 *
 * Two local times don't map to exactly one instant around a DST change: the
 * skipped hour in spring doesn't exist, and the repeated hour in autumn
 * happens twice. Both resolve to the *later* instant, which is what
 * Postgres's `AT TIME ZONE` does (the 0010 backfill used it): 02:30 on the
 * spring-forward day becomes 03:30 PDT, and 01:30 on the fall-back day is
 * 01:30 PST. Keep the two in agreement.
 */
export function localToInstant(
  date: string,
  time: string,
  timeZone: string = DEFAULT_EVENT_TIME_ZONE,
): Temporal.Instant {
  return Temporal.PlainDateTime.from(`${date}T${time}`)
    .toZonedDateTime(timeZone, { disambiguation: "later" })
    .toInstant();
}

/**
 * The start and end instants of an event given as one local date plus start
 * and end times. An end time earlier than the start means the event runs
 * past midnight, so it ends on the following day.
 */
export function eventInstants(
  date: string,
  startTime: string,
  endTime: string,
  timeZone: string = DEFAULT_EVENT_TIME_ZONE,
): { start: Temporal.Instant; end: Temporal.Instant } {
  const endsNextDay =
    Temporal.PlainTime.compare(
      Temporal.PlainTime.from(endTime),
      Temporal.PlainTime.from(startTime),
    ) < 0;
  const endDate = endsNextDay
    ? Temporal.PlainDate.from(date).add({ days: 1 }).toString()
    : date;
  return {
    start: localToInstant(date, startTime, timeZone),
    end: localToInstant(endDate, endTime, timeZone),
  };
}

/** The local date ("YYYY-MM-DD") and time ("HH:MM") of an instant in `timeZone`. */
export function instantToLocal(
  instant: Date | Temporal.Instant,
  timeZone: string = DEFAULT_EVENT_TIME_ZONE,
): { date: string; time: string } {
  const zoned = (
    instant instanceof Date
      ? Temporal.Instant.fromEpochMilliseconds(instant.getTime())
      : instant
  ).toZonedDateTimeISO(timeZone);
  return {
    date: zoned.toPlainDate().toString(),
    time: zoned.toPlainTime().toString({ smallestUnit: "minute" }),
  };
}

/** Whether `timeZone` is an IANA zone name this runtime knows. */
export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

/** Every IANA zone name the runtime knows, for zone pickers. */
export function timeZoneOptions(): { value: string; label: string }[] {
  const zones = Intl.supportedValuesOf("timeZone");
  // Some runtimes leave out "UTC" and the zone we default to; include them.
  const all = new Set([DEFAULT_EVENT_TIME_ZONE, ...zones]);
  return [...all].sort().map((zone) => ({
    value: zone,
    label: zone.replaceAll("_", " "),
  }));
}

/**
 * The `startsAt`/`endsAt` column values for an event's wall-clock date and
 * times in its zone.
 */
export function eventInstantColumns(event: {
  date: string;
  startTime: string;
  endTime: string;
  timeZone: string;
}): { startsAt: Date; endsAt: Date } {
  const { start, end } = eventInstants(
    event.date,
    event.startTime,
    event.endTime,
    event.timeZone,
  );
  return {
    startsAt: new Date(start.epochMilliseconds),
    endsAt: new Date(end.epochMilliseconds),
  };
}

/**
 * An event's date and start/end times as they read on the wall in its own
 * zone, derived from its instants.
 */
export function eventLocalSchedule(event: {
  startsAt: Date;
  endsAt: Date;
  timeZone: string;
}): { date: string; startTime: string; endTime: string } {
  const start = instantToLocal(event.startsAt, event.timeZone);
  const end = instantToLocal(event.endsAt, event.timeZone);
  return { date: start.date, startTime: start.time, endTime: end.time };
}

/** A stored time of day ("19:00:00", or null) as an `<input type=time>` value. */
export function timeInputValue(time: string | null): string {
  return time ? time.slice(0, 5) : "";
}
