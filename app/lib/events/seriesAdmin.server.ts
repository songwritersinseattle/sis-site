import { purgeAttachments } from "~/lib/attachments.server";
import { db, type DbOrTx } from "~/lib/db";
import { eventSeries } from "~/lib/db/schema";
import {
  buildRRule,
  recurrenceColumns,
  type ParsedRRule,
} from "~/lib/events/schedule";
import { copyCategoryTierFieldsToSeries } from "~/lib/events/tiers.server";
import {
  deleteSeries as deleteSeriesRow,
  insertSeries,
  updateSeries,
} from "~/lib/repositories/eventSeries.server";
import { insertScheduleHistory } from "~/lib/repositories/seriesScheduleHistory.server";

type SeriesInsert = typeof eventSeries.$inferInsert;

/**
 * Creates a series with its category's registration tier fields copied on.
 * Its schedule (recurrence and start/end time) is set from the series edit
 * page's Schedule section, not here — until then it has none.
 */
export async function createSeries(
  input: { name: string; slug: string; categoryId: number },
  dbOrTx: DbOrTx = db,
): Promise<{ id: number }> {
  return dbOrTx.transaction(async (tx) => {
    const series = await insertSeries(tx, input);
    await copyCategoryTierFieldsToSeries(input.categoryId, series.id, tx);
    return series;
  });
}

export async function deleteSeries(
  seriesId: number,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await deleteSeriesRow(dbOrTx, seriesId);
  // Attachments have no foreign key to their record, so they don't cascade.
  await purgeAttachments("event_series", seriesId, dbOrTx);
}

export async function updateSeriesInfo(
  seriesId: number,
  values: Partial<Omit<SeriesInsert, "id">>,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await updateSeries(dbOrTx, seriesId, values);
}

/** Changes a series' schedule and records the change in its history. */
export async function updateSeriesSchedule(
  seriesId: number,
  schedule: {
    recurrence: ParsedRRule;
    startTime: string;
    endTime: string;
    timeZone?: string;
  },
  changedBy: string | null,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  const { recurrence, ...times } = schedule;
  await updateSeries(dbOrTx, seriesId, {
    ...times,
    ...recurrenceColumns(recurrence),
  });
  await insertScheduleHistory(dbOrTx, {
    seriesId,
    rrule: buildRRule(recurrence),
    changedBy,
  });
}

export async function updateSeriesCustomFields(
  seriesId: number,
  customFields: Record<string, string | null>,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await updateSeriesInfo(seriesId, { customFields }, dbOrTx);
}
