import { type SQL } from "drizzle-orm";
import { db, type DbOrTx } from "~/lib/db";
import { events, eventSeries } from "../db/schema";
import {
  getUpcomingDates,
  mergeOccurrencesWithEvents,
  seriesRRule,
} from "./schedule";
import { listSeriesWhere } from "~/lib/repositories/eventSeries.server";
import { listSeriesEventsOnDates } from "~/lib/repositories/events.server";

export type UpcomingSeriesDate = {
  // Stable rrule-projected identity for the occurrence.
  originalDate: string;
  // Effective date to show/act on — differs from originalDate once rescheduled.
  date: string;
  event: typeof events.$inferSelect | null;
};

export type SeriesWithUpcomingDates = typeof eventSeries.$inferSelect & {
  upcomingDates: UpcomingSeriesDate[];
};

/**
 * Series matching `where`, each with its upcoming rrule occurrences merged
 * with any materialized event rows (via the shared merge in schedule.ts).
 * By default — the public-facing semantic — cancelled and hidden (#226)
 * occurrences are dropped; pass `includeCancelled`/`includeHidden: true` to
 * keep them with their event row attached. Rescheduled occurrences report
 * their current date, not the original one.
 */
export async function resolveUpcomingSeriesDates(
  where: SQL | undefined,
  count = 12,
  {
    includeCancelled = false,
    includeHidden = false,
  }: { includeCancelled?: boolean; includeHidden?: boolean } = {},
  dbOrTx: DbOrTx = db,
): Promise<SeriesWithUpcomingDates[]> {
  const allSeries = await listSeriesWhere(dbOrTx, where);

  const seriesWithDateStrings = allSeries
    .map((series) => {
      const rrule = seriesRRule(series);
      return {
        series,
        dateStrings: rrule
          ? getUpcomingDates(rrule, count, series.timeZone)
          : [],
      };
    })
    .filter(({ dateStrings }) => dateStrings.length > 0);

  const seriesIds = seriesWithDateStrings.map(({ series }) => series.id);
  const allDates = [
    ...new Set(seriesWithDateStrings.flatMap(({ dateStrings }) => dateStrings)),
  ];

  const eventRows =
    seriesIds.length > 0 && allDates.length > 0
      ? await listSeriesEventsOnDates(dbOrTx, seriesIds, allDates)
      : [];
  const eventsBySeries = new Map<number, (typeof eventRows)[number][]>();
  for (const event of eventRows) {
    if (event.seriesId === null) continue;
    const list = eventsBySeries.get(event.seriesId) ?? [];
    list.push(event);
    eventsBySeries.set(event.seriesId, list);
  }

  return seriesWithDateStrings.map(({ series, dateStrings }) => ({
    ...series,
    upcomingDates: mergeOccurrencesWithEvents(
      dateStrings,
      eventsBySeries.get(series.id) ?? [],
    ).filter(
      ({ event }) =>
        (includeCancelled || event?.status !== "cancelled") &&
        (includeHidden || event?.isPublic !== false),
    ),
  }));
}
