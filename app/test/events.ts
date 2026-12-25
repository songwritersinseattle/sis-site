import { DEFAULT_EVENT_TIME_ZONE } from "~/lib/dateFormat";
import { eventInstantColumns } from "~/lib/events/eventTime";

/**
 * `startsAt`/`endsAt` for an event fixture, given as the wall-clock date and
 * times in its zone. Defaults to an evening show on 2026-06-13.
 */
export function eventTimes({
  date = "2026-06-13",
  startTime = "19:00",
  endTime = "21:00",
  timeZone = DEFAULT_EVENT_TIME_ZONE,
}: {
  date?: string;
  startTime?: string;
  endTime?: string;
  timeZone?: string;
} = {}) {
  return eventInstantColumns({ date, startTime, endTime, timeZone });
}
