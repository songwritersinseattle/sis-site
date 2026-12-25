import { db, type DbOrTx } from "~/lib/db";
import { events, eventSeries } from "../db/schema";
import { isRRuleOccurrence, seriesRRule } from "./schedule";
import { eventInstantColumns, timeInputValue } from "./eventTime";
import { copySeriesHostsToEvent } from "./hosts.server";
import { copySeriesTierFieldsToEvent } from "./tiers.server";
import { findSeriesById } from "~/lib/repositories/eventSeries.server";
import { insertEvent, findSeriesEvent } from "~/lib/repositories/events.server";

/**
 * Fields copied from a series when an event is first materialized, in the
 * shape of the event-info form (wall-clock times). Throws
 * when the series has no start/end time yet — an event can't exist without
 * them, so callers check `hasScheduleTimes` first to give a friendly error.
 */
export function seriesEventDefaultsForInsert(
  series: typeof eventSeries.$inferSelect,
) {
  if (!hasScheduleTimes(series)) {
    throw new Error(`Series ${series.id} has no start and end time set.`);
  }
  return {
    location: series.location,
    customFields: series.customFields,
    description: series.description,
    startTime: timeInputValue(series.startTime),
    endTime: timeInputValue(series.endTime),
    timeZone: series.timeZone,
    // Explicit rather than left to fall through to the events table's own
    // default (hidden, matching #296's "new events start as a draft"
    // workflow) — an occurrence materialized from an already-live series
    // should inherit that series' current visibility, not silently go dark
    // the moment it's created. A private/inactive series' occurrences stay
    // hidden too, same as before.
    isPublic: series.isPublic,
  };
}

/**
 * The series' defaults as columns of a new event row on `date` (its local
 * date in the series' zone): the wall-clock times become instants there.
 */
export function seriesEventRowValues(
  series: typeof eventSeries.$inferSelect,
  date: string,
) {
  const { startTime, endTime, ...defaults } =
    seriesEventDefaultsForInsert(series);
  return {
    ...defaults,
    ...eventInstantColumns({
      date,
      startTime,
      endTime,
      timeZone: defaults.timeZone,
    }),
  };
}

/** Whether the series has the start and end time its events are created with. */
export function hasScheduleTimes(
  series: Pick<typeof eventSeries.$inferSelect, "startTime" | "endTime">,
): boolean {
  return series.startTime !== null && series.endTime !== null;
}

export async function resolveEventByOriginalDate(
  series: { id: number } & Parameters<typeof seriesRRule>[0],
  originalDate: string,
  dbOrTx: DbOrTx = db,
): Promise<{ event: typeof events.$inferSelect }> {
  const eventByOriginalDate = await findSeriesEvent(
    dbOrTx,
    series.id,
    originalDate,
  );
  if (eventByOriginalDate) return { event: eventByOriginalDate };

  const rrule = seriesRRule(series);
  if (!rrule || !isRRuleOccurrence(rrule, originalDate)) {
    throw new Response(`No event from series found on ${originalDate}.`, {
      status: 404,
    });
  }

  // Look up full series to copy content defaults onto the new event row.
  const fullSeries = await findSeriesById(dbOrTx, series.id);
  if (!fullSeries) throw new Response("Series not found", { status: 404 });

  // If this races a concurrent write for the same (seriesId, originalDate),
  // the unique constraint throws rather than silently overwriting it.
  const event = await insertEvent(dbOrTx, {
    seriesId: series.id,
    originalDate: originalDate,
    status: "scheduled",
    ...seriesEventRowValues(fullSeries, originalDate),
  });

  await copySeriesHostsToEvent(series.id, event.id, dbOrTx);
  await copySeriesTierFieldsToEvent(series.id, event.id, dbOrTx);

  return { event };
}
