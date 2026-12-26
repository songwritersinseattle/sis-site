import { db, type DbOrTx } from "~/lib/db";
import { getBannerUrls, getSeriesBannerUrls } from "./banners.server";
import type { SeriesWithAvailability } from "./tierApplicationForm";
import type { SeriesWithUpcomingDates } from "./upcomingSeriesDates.server";
import {
  capacityKey,
  getConfirmedCounts,
  getEffectiveCapacities,
} from "./capacity.server";
import {
  getEventTierFieldsForPairs,
  getPerformerTiersForSeries,
} from "./tiers.server";
import { countPendingByEvent } from "~/lib/repositories/registrationRequests.server";

export type RosterStatus = "full" | "limited";

/** "limited" is when the pending applications would fill the roster. */
function rosterStatus(
  confirmed: number,
  pending: number,
  capacity: number | null,
): RosterStatus | null {
  if (capacity === null) return null;
  if (confirmed >= capacity) return "full";
  return confirmed + pending >= capacity ? "limited" : null;
}

/**
 * The performer roster's status for each of these series events that has one
 * worth saying, keyed by event id.
 */
export async function getRosterStatuses(
  seriesEvents: { eventId: number; seriesId: number }[],
  dbOrTx: DbOrTx = db,
): Promise<Record<number, RosterStatus>> {
  const tiers = await getPerformerTiersForSeries(
    [...new Set(seriesEvents.map((e) => e.seriesId))],
    dbOrTx,
  );
  const pairs = seriesEvents.flatMap(({ eventId, seriesId }) => {
    const tier = tiers.get(seriesId);
    return tier ? [{ eventId, seriesId, tierId: tier.id }] : [];
  });
  if (pairs.length === 0) return {};

  const eventIds = pairs.map((p) => p.eventId);
  const tierIds = [...new Set(pairs.map((p) => p.tierId))];
  const [confirmed, capacities, pendingRows] = await Promise.all([
    getConfirmedCounts(eventIds, tierIds, dbOrTx),
    getEffectiveCapacities(pairs, dbOrTx),
    countPendingByEvent(dbOrTx, eventIds, tierIds),
  ]);
  const pending = new Map(pendingRows.map((r) => [r.eventId, r.count]));

  const statuses: Record<number, RosterStatus> = {};
  for (const { eventId, tierId } of pairs) {
    const key = capacityKey(eventId, tierId);
    const status = rosterStatus(
      confirmed.get(key) ?? 0,
      pending.get(eventId) ?? 0,
      capacities.get(key) ?? null,
    );
    if (status) statuses[eventId] = status;
  }
  return statuses;
}

/**
 * Annotates each series' upcoming dates with performer-roster fullness, by
 * looking up confirmed/pending registration counts against the effective
 * per-date capacity (event-level override, falling back to the series
 * default). Used by /showcases (all series in a category).
 */
export async function attachAvailability(
  seriesWithDates: SeriesWithUpcomingDates[],
  dbOrTx: DbOrTx = db,
): Promise<SeriesWithAvailability[]> {
  const allSeriesIds = seriesWithDates.map((s) => s.id);

  const performerTiersBySeries = await getPerformerTiersForSeries(
    allSeriesIds,
    dbOrTx,
  );

  const capacityPairs = seriesWithDates.flatMap((s) => {
    const tier = performerTiersBySeries.get(s.id);
    if (!tier) return [];
    return s.upcomingDates
      .map((d) => d.event?.id)
      .filter((id): id is number => id !== undefined)
      .map((eventId) => ({ eventId, seriesId: s.id, tierId: tier.id }));
  });
  const eventIds = [...new Set(capacityPairs.map((p) => p.eventId))];
  const performerTierIds = [...new Set(capacityPairs.map((p) => p.tierId))];

  const datedEvents = seriesWithDates.flatMap((s) =>
    s.upcomingDates.flatMap(({ event }) => (event ? [event] : [])),
  );
  const [
    confirmedCounts,
    capacities,
    pendingCountRows,
    tierFieldsByPair,
    eventBanners,
    seriesBanners,
  ] = await Promise.all([
    getConfirmedCounts(eventIds, performerTierIds, dbOrTx),
    getEffectiveCapacities(capacityPairs, dbOrTx),
    eventIds.length > 0 && performerTierIds.length > 0
      ? countPendingByEvent(dbOrTx, eventIds, performerTierIds)
      : Promise.resolve([]),
    getEventTierFieldsForPairs(capacityPairs, dbOrTx),
    getBannerUrls(datedEvents, "large", dbOrTx),
    getSeriesBannerUrls(allSeriesIds, "large", dbOrTx),
  ]);

  const pendingByEvent = new Map(
    pendingCountRows.map((r) => [r.eventId, r.count]),
  );

  return seriesWithDates.map((s) => {
    const performerTier = performerTiersBySeries.get(s.id) ?? null;
    return {
      ...s,
      // Which tier a new application to this series should submit — the
      // multi-series calendar flow (TierApplicationForm) has no tier picker
      // of its own, so it resolves this here rather than the server action
      // guessing it (#171 follow-up).
      performerTierId: performerTier?.id ?? null,
      bannerUrl: seriesBanners.get(s.id) ?? null,
      // Only offer dates an admin has already created an event for — an
      // rrule-projected date with no materialized row isn't requestable yet.
      upcomingDates: s.upcomingDates
        .filter(({ event }) => event !== null)
        .map(({ originalDate, date, event }) => {
          const bannerUrl = event
            ? (eventBanners.get(event.id) ?? null)
            : (seriesBanners.get(s.id) ?? null);
          if (!event || !performerTier)
            return {
              originalDate,
              date,
              bannerUrl,
              isFull: false,
              isPotentiallyFull: false,
              performerCapacity: null,
              performerTierFields: [],
            };
          const key = capacityKey(event.id, performerTier.id);
          const confirmed = confirmedCounts.get(key) ?? 0;
          const pending = pendingByEvent.get(event.id) ?? 0;
          const capacity = capacities.get(key) ?? null;
          const status = rosterStatus(confirmed, pending, capacity);
          const isFull = status === "full";
          const isPotentiallyFull = status === "limited";
          return {
            originalDate,
            date,
            bannerUrl,
            isFull,
            isPotentiallyFull,
            performerCapacity: capacity,
            // This event's own copy of the performer tier's application
            // fields (#178) — each event gets its own copy at
            // materialization time, so a one-off date can carry different
            // questions than the rest of the series.
            performerTierFields: tierFieldsByPair.get(key) ?? [],
            event,
          };
        }),
    };
  });
}
