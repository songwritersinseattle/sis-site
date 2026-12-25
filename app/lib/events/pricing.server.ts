import { db, type ReadDb } from "~/lib/db";
import { capacityKey } from "~/lib/events/capacity.server";
import { findEventById } from "~/lib/repositories/events.server";
import { listEventTierSettings } from "~/lib/repositories/eventTierSettings.server";
import { listSeriesTierDefaults } from "~/lib/repositories/seriesTierDefaults.server";

/**
 * Resolves the effective price (in cents; null means free) for each
 * (event, tier) pair, in two queries total.
 *
 * Unlike capacity, this is a coalesce rather than "presence wins": an
 * eventTierSettings row with a null price falls through to
 * seriesTierDefaults.defaultPrice rather than meaning "free at this event".
 * eventTierSettings rows already get created for capacity/registrationOpen
 * reasons unrelated to pricing — treating a null price there as free would
 * silently zero out an event's price the moment any other per-event
 * override existed. A price of 0 is the real value meaning "free at this
 * specific level". Keys of the returned map come from capacityKey().
 *
 * Pass `tx` (rather than the default `db`) to run this as part of a
 * caller's transaction.
 */
export async function getEffectiveTierPrices(
  pairs: { eventId: number; seriesId?: number | null; tierId: number }[],
  dbOrTx: ReadDb = db,
): Promise<Map<string, number | null>> {
  const result = new Map<string, number | null>();
  if (pairs.length === 0) return result;

  const eventIds = [...new Set(pairs.map((p) => p.eventId))];
  const tierIds = [...new Set(pairs.map((p) => p.tierId))];
  const seriesIds = [
    ...new Set(
      pairs.map((p) => p.seriesId).filter((id): id is number => id != null),
    ),
  ];

  const eventRows = await listEventTierSettings(dbOrTx, eventIds, tierIds);
  const seriesRows =
    seriesIds.length > 0
      ? await listSeriesTierDefaults(dbOrTx, seriesIds, tierIds)
      : [];

  const eventPriceByKey = new Map(
    eventRows.map((r) => [capacityKey(r.eventId, r.tierId), r.price]),
  );
  const seriesPriceByKey = new Map(
    seriesRows.map((r) => [`${r.seriesId}:${r.tierId}`, r.defaultPrice]),
  );

  for (const p of pairs) {
    const key = capacityKey(p.eventId, p.tierId);
    const eventPrice = eventPriceByKey.get(key);
    if (eventPrice != null) {
      result.set(key, eventPrice);
    } else if (
      p.seriesId != null &&
      seriesPriceByKey.get(`${p.seriesId}:${p.tierId}`) != null
    ) {
      result.set(key, seriesPriceByKey.get(`${p.seriesId}:${p.tierId}`)!);
    } else {
      result.set(key, null);
    }
  }
  return result;
}

/**
 * Single-pair wrapper over {@link getEffectiveTierPrices}. Pass `tx` to run
 * as part of a caller's transaction.
 */
export async function getEffectiveTierPrice(
  eventId: number,
  tierId: number,
  seriesId: number | null,
  dbOrTx: ReadDb = db,
): Promise<number | null> {
  const prices = await getEffectiveTierPrices(
    [{ eventId, seriesId, tierId }],
    dbOrTx,
  );
  return prices.get(capacityKey(eventId, tierId)) ?? null;
}

/**
 * Wrapper over {@link getEffectiveTierPrice} for callers that only have an
 * `eventId` on hand (e.g. a registration row), not the event's `seriesId` —
 * looks it up first. Pass `tx` to run as part of a caller's transaction.
 */
export async function getEffectiveTierPriceForEvent(
  eventId: number,
  tierId: number,
  dbOrTx: ReadDb = db,
): Promise<number | null> {
  const event = await findEventById(dbOrTx, eventId);
  return getEffectiveTierPrice(
    eventId,
    tierId,
    event?.seriesId ?? null,
    dbOrTx,
  );
}
