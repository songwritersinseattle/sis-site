import { purgeAttachments } from "~/lib/attachments.server";
import { DEFAULT_EVENT_TIME_ZONE } from "~/lib/dateFormat";
import {
  eventInstantColumns,
  eventLocalSchedule,
} from "~/lib/events/eventTime";
import { db, type DbOrTx } from "~/lib/db";
import { events } from "~/lib/db/schema";
import { copySeriesHostsToEvent } from "~/lib/events/hosts.server";
import { seriesEventRowValues } from "~/lib/events/resolveEventByDate.server";
import { cancelAllRegistrationsForEvent } from "~/lib/events/rsvp.server";
import {
  copyCategoryTierFieldsToEvent,
  copySeriesTierFieldsToEvent,
} from "~/lib/events/tiers.server";
import { findSeriesById } from "~/lib/repositories/eventSeries.server";
import {
  deleteEvent as deleteEventRow,
  insertEvent,
  updateEvent,
  findEventById,
  findSeriesEvent,
} from "~/lib/repositories/events.server";

type EventInsert = typeof events.$inferInsert;

/**
 * The editable event-info fields, as submitted by EventInfoForm. The start
 * and end are wall-clock times in `timeZone` ("HH:MM"); they become the
 * event's instants on the day it falls on.
 */
export type EventInfoValues = Omit<
  EventInsert,
  | "id"
  | "seriesId"
  | "categoryId"
  | "originalDate"
  | "status"
  | "startsAt"
  | "endsAt"
> & { startTime: string; endTime: string };

/** An event's wall-clock schedule, any part of which can be changed. */
type ScheduleChange = Partial<{
  date: string;
  startTime: string;
  endTime: string;
  timeZone: string;
}>;

function definedOnly<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(value).filter(([, v]) => v !== undefined),
  ) as Partial<T>;
}

/**
 * The `startsAt`/`endsAt`/`timeZone` an event gets when `change` is applied
 * to its current wall-clock schedule: anything not named keeps its current
 * wall-clock value, so moving an event to another date leaves its times
 * alone and changing its zone keeps the same times on the clock.
 */
async function changedSchedule(
  eventId: number,
  change: ScheduleChange,
  dbOrTx: DbOrTx,
) {
  const event = await findEventById(dbOrTx, eventId);
  if (!event) throw new Error(`Event ${eventId} not found`);
  const timeZone = change.timeZone ?? event.timeZone;
  return {
    timeZone,
    ...eventInstantColumns({
      ...eventLocalSchedule(event),
      ...definedOnly(change),
      timeZone,
    }),
  };
}

/**
 * Creates a one-off event that belongs to no series. Its category supplies
 * its registration tiers and fields, the same role a series' category
 * plays for the events in it.
 */
export async function createStandaloneEvent(
  input: {
    categoryId: number;
    title: string;
    date: string;
    startTime: string;
    endTime: string;
    timeZone?: string;
  },
  dbOrTx: DbOrTx = db,
): Promise<{ id: number }> {
  const timeZone = input.timeZone ?? DEFAULT_EVENT_TIME_ZONE;
  return dbOrTx.transaction(async (tx) => {
    const event = await insertEvent(tx, {
      categoryId: input.categoryId,
      // Nothing rescheduled this event out of a series occurrence, so its
      // original date is simply the date it was created for.
      originalDate: input.date,
      title: input.title,
      timeZone,
      ...eventInstantColumns({ ...input, timeZone }),
      status: "scheduled",
    });

    await copyCategoryTierFieldsToEvent(input.categoryId, event.id, tx);
    return event;
  });
}

/**
 * Creates the event for a series occurrence, copying the series' current
 * hosts and tier fields onto it. `isPublic` isn't part of `info` — it falls
 * through to the events table's own default (hidden), matching the "new
 * event starts as a draft until published" workflow (#296 follow-up).
 */
export async function createSeriesEvent(
  seriesId: number,
  originalDate: string,
  info: EventInfoValues,
  dbOrTx: DbOrTx = db,
): Promise<{ id: number }> {
  return dbOrTx.transaction(async (tx) => {
    // The event's zone is the series' unless the caller picked one.
    const timeZone =
      info.timeZone ??
      (await findSeriesById(tx, seriesId))?.timeZone ??
      DEFAULT_EVENT_TIME_ZONE;
    const { startTime, endTime, ...rest } = info;
    const event = await insertEvent(tx, {
      seriesId,
      originalDate,
      status: "scheduled",
      ...rest,
      timeZone,
      ...eventInstantColumns({
        date: originalDate,
        startTime,
        endTime,
        timeZone,
      }),
    });

    await copySeriesHostsToEvent(seriesId, event.id, tx);
    await copySeriesTierFieldsToEvent(seriesId, event.id, tx);
    return event;
  });
}

/**
 * Moves a series occurrence to `newDate`, materializing its event row if it
 * doesn't exist yet: rescheduling is "create or update the event for this
 * (series, originalDate)".
 */
export async function rescheduleSeriesEvent(
  series: Parameters<typeof seriesEventRowValues>[0],
  originalDate: string,
  newDate: string,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await dbOrTx.transaction(async (tx) => {
    const existing = await findSeriesEvent(tx, series.id, originalDate);
    let eventId: number;
    if (existing) {
      eventId = existing.id;
      await updateEvent(tx, eventId, {
        status: "rescheduled",
        ...(await changedSchedule(eventId, { date: newDate }, tx)),
      });
    } else {
      const event = await insertEvent(tx, {
        seriesId: series.id,
        originalDate,
        status: "rescheduled",
        ...seriesEventRowValues(series, newDate),
      });
      eventId = event.id;
    }
    await copySeriesHostsToEvent(series.id, eventId, tx);
    await copySeriesTierFieldsToEvent(series.id, eventId, tx);
  });
}

/**
 * Updates an event's editable info fields. A change to the start, end or
 * zone is a change to the wall-clock schedule, so the instants follow it.
 */
export async function updateEventInfo(
  eventId: number,
  values: Partial<EventInfoValues>,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  const { startTime, endTime, timeZone, ...rest } = values;
  await dbOrTx.transaction(async (tx) => {
    const schedule =
      startTime !== undefined || endTime !== undefined || timeZone !== undefined
        ? await changedSchedule(eventId, { startTime, endTime, timeZone }, tx)
        : {};
    await updateEvent(tx, eventId, { ...rest, ...schedule });
  });
}

/**
 * Cancels an event and everything riding on it: every active registration is
 * cancelled, captured payments are refunded, and outstanding checkout holds
 * have their PaymentIntents cancelled (cancelAllRegistrationsForEvent).
 *
 * `date` optionally moves the event's date at the same time — the series
 * admin cancels at the occurrence's original date, so a previously
 * rescheduled event shows as cancelled in its original slot.
 */
export async function cancelEvent(
  eventId: number,
  options: { date?: string } = {},
  dbOrTx: DbOrTx = db,
): Promise<void> {
  const schedule = options.date
    ? await changedSchedule(eventId, { date: options.date }, dbOrTx)
    : {};
  await updateEvent(dbOrTx, eventId, { status: "cancelled", ...schedule });
  await cancelAllRegistrationsForEvent(eventId, dbOrTx);
}

export async function uncancelEvent(
  eventId: number,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await updateEvent(dbOrTx, eventId, { status: "scheduled" });
}

export async function deleteEvent(
  eventId: number,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await deleteEventRow(dbOrTx, eventId);
  // Attachments have no foreign key to their record, so they don't cascade.
  await purgeAttachments("event", eventId, dbOrTx);
}
