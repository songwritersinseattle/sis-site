import { db, type DbOrTx, type ReadDb } from "~/lib/db";
import { effectiveEventInfoFromEvent } from "./effectiveEventInfo";
import { findSeriesById } from "~/lib/repositories/eventSeries.server";
import { findEventById } from "~/lib/repositories/events.server";

/**
 * Shared preamble for admin routes nested under /admin/events/series/:seriesId/
 * events/:eventId — parses both params, 404s on anything missing or
 * mismatched, and returns the series + event pair.
 */
export async function loadSeriesEvent(
  params: {
    seriesId?: string;
    eventId?: string;
  },
  dbOrTx: DbOrTx = db,
) {
  const seriesId = Number(params.seriesId);
  const eventId = Number(params.eventId);
  if (isNaN(seriesId) || isNaN(eventId)) {
    throw new Response("Not Found", { status: 404 });
  }

  const series = await findSeriesById(dbOrTx, seriesId);
  if (!series) throw new Response("Not Found", { status: 404 });

  const event = await findEventById(dbOrTx, eventId);
  if (!event || event.seriesId !== seriesId) {
    throw new Response("Not Found", { status: 404 });
  }

  return {
    series,
    event,
    effective: effectiveEventInfoFromEvent(event, series),
  };
}

export async function loadEvent(eventId: number, dbOrTx: ReadDb = db) {
  const event = await findEventById(dbOrTx, eventId);
  if (!event) return null;

  const series = event.seriesId
    ? await findSeriesById(dbOrTx, event.seriesId)
    : null;

  return {
    event,
    series,
    effective: effectiveEventInfoFromEvent(event, series),
  };
}
