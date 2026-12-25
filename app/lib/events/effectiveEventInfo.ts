import type { InferSelectModel } from "drizzle-orm";
import type { events, eventSeries } from "~/lib/db/schema";
import { eventLocalSchedule, timeInputValue } from "~/lib/events/eventTime";
import { seriesRRule } from "~/lib/events/schedule";

type OnlineKey = "onlineUrl" | "onlineInstructions";

// A row as it may arrive on the client, with the join details stripped.
type WithOptionalOnlineDetails<T extends Record<OnlineKey, unknown>> = Omit<
  T,
  OnlineKey
> &
  Partial<Pick<T, OnlineKey>>;
type SeriesRow = WithOptionalOnlineDetails<
  InferSelectModel<typeof eventSeries>
>;
type EventRow = WithOptionalOnlineDetails<InferSelectModel<typeof events>>;

type WithRequiredProperties<T, K extends keyof T> = Omit<T, K> &
  Required<Pick<T, K>>;

export type EffectiveEventInfo = Pick<
  InferSelectModel<typeof events>,
  | "title"
  | "description"
  | "timeZone"
  | "location"
  | "customFields"
  // An event either carries its own categoryId (standalone) or inherits its
  // series' — see the check constraint on `events`. Either way this is the
  // one category to read fields and registration tiers from.
  | "categoryId"
> & {
  // The event's wall-clock times in its zone ("HH:MM", blank when a series
  // has no schedule yet), derived from the instants.
  startTime: string;
  endTime: string;
  // Optional, unlike the other fields: loaders that ship event/series data to
  // the browser strip the join details out (omitOnlineDetails), and the
  // client-side components that take an EffectiveEventInfo never need them.
  onlineUrl?: InferSelectModel<typeof events>["onlineUrl"];
  onlineInstructions?: InferSelectModel<typeof events>["onlineInstructions"];
  eventId?: InferSelectModel<typeof events>["id"];
  eventSeriesId?: InferSelectModel<typeof eventSeries>["id"];
  // The event's local calendar date, derived from its instants.
  date?: string;
  startsAt?: InferSelectModel<typeof events>["startsAt"];
  endsAt?: InferSelectModel<typeof events>["endsAt"];
  rrule?: string | null;
};

type EventProps = "eventId" | "date";
type EventSeriesProps = "eventSeriesId" | "rrule";

export type EffectiveEventInfoWithEvent = WithRequiredProperties<
  EffectiveEventInfo,
  EventProps
>;
export type EffectiveEventInfoWithEventSeries = WithRequiredProperties<
  EffectiveEventInfo,
  EventSeriesProps
>;
export type EffectiveEventInfoWithEventAndEventSeries = WithRequiredProperties<
  EffectiveEventInfo,
  EventProps | EventSeriesProps
>;

function isPresent(value: string | null | undefined): value is string {
  if (value == null) {
    return false;
  }

  return value.trim().length > 0;
}

function presence<T extends Parameters<typeof isPresent>[0]>(
  value: T | null | undefined,
): T | null | undefined {
  if (isPresent(value)) {
    return value;
  }

  return undefined;
}

export function mergeSeriesAndEvent(
  series: SeriesRow,
  event: EventRow,
): EffectiveEventInfoWithEventAndEventSeries;
export function mergeSeriesAndEvent(
  series: SeriesRow,
  event?: EventRow | null,
): EffectiveEventInfoWithEventSeries;
export function mergeSeriesAndEvent(
  series: SeriesRow,
  event?: EventRow | null,
): EffectiveEventInfoWithEventSeries {
  if (!event) {
    return {
      ...series,
      rrule: seriesRRule(series),
      startTime: timeInputValue(series.startTime),
      endTime: timeInputValue(series.endTime),
      eventSeriesId: series.id,
      title: series.name,
    };
  }

  return {
    ...series,
    rrule: seriesRRule(series),
    eventSeriesId: series.id,
    eventId: event.id,
    categoryId: event.categoryId ?? series.categoryId,
    title: presence(event.title) ?? series.name,
    description: event.description ?? series.description,
    ...eventLocalSchedule(event),
    // The event's own zone and instants, not the series' (spread above).
    timeZone: event.timeZone,
    startsAt: event.startsAt,
    endsAt: event.endsAt,
    location: event.location ?? series.location,
    onlineUrl: presence(event.onlineUrl) ?? series.onlineUrl,
    onlineInstructions:
      presence(event.onlineInstructions) ?? series.onlineInstructions,
    customFields: event.customFields ?? series.customFields,
  };
}

export function effectiveEventInfoFromEvent(
  event: EventRow,
  series: SeriesRow,
): EffectiveEventInfoWithEventAndEventSeries;
export function effectiveEventInfoFromEvent(
  event: EventRow,
  series?: SeriesRow | null,
): EffectiveEventInfoWithEvent;
export function effectiveEventInfoFromEvent(
  event: EventRow,
  series?: SeriesRow | null,
): EffectiveEventInfoWithEvent {
  if (series) {
    return mergeSeriesAndEvent(series, event);
  }

  return {
    ...event,
    ...eventLocalSchedule(event),
    eventId: event.id,
  };
}
