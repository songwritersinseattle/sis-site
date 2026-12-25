import { lockPgAdvisory } from "@ballast-js/database";
import { db, type DbOrTx, type Tx } from "~/lib/db";
import { countPendingByEventAndTier } from "~/lib/repositories/registrationRequests.server";
import {
  countConfirmedAndHeld,
  countConfirmedByEventAndTier,
} from "~/lib/repositories/registrations.server";
import {
  findEventTierSetting,
  listEventTierSettings,
} from "~/lib/repositories/eventTierSettings.server";
import { listSeriesTierDefaults } from "~/lib/repositories/seriesTierDefaults.server";

export function capacityKey(eventId: number, tierId: number): string {
  return `${eventId}:${tierId}`;
}

/**
 * Resolves the effective capacity for each (event, tier) pair, in two
 * queries total. The rule: an event-level eventTierSettings row wins —
 * even when its capacity is null, which means "unlimited for this event" —
 * otherwise the series-level seriesTierDefaults row applies, otherwise
 * null (unlimited). Keys of the returned map come from capacityKey().
 *
 * Pass `tx` (rather than the default `db`) to run this as part of a
 * caller's transaction — e.g. so a capacity check and the registration
 * insert it gates stay atomic.
 */
export async function getEffectiveCapacities(
  pairs: { eventId: number; seriesId?: number | null; tierId: number }[],
  dbOrTx: DbOrTx = db,
): Promise<Map<string, number | null>> {
  const result = new Map<string, number | null>();
  if (pairs.length === 0) return result;

  const eventIds = [...new Set(pairs.map((p) => p.eventId))];
  const tierIds = [...new Set(pairs.map((p) => p.tierId))];
  // `!= null` on purpose: a standalone event's pair carries no seriesId at
  // all, so undefined has to be filtered out here alongside null.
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

  const eventCapByKey = new Map(
    eventRows.map((r) => [capacityKey(r.eventId, r.tierId), r.capacity]),
  );
  const seriesCapByKey = new Map(
    seriesRows.map((r) => [`${r.seriesId}:${r.tierId}`, r.defaultCapacity]),
  );

  for (const p of pairs) {
    const key = capacityKey(p.eventId, p.tierId);
    if (eventCapByKey.has(key)) {
      result.set(key, eventCapByKey.get(key)!);
    } else if (
      p.seriesId != null &&
      seriesCapByKey.has(`${p.seriesId}:${p.tierId}`)
    ) {
      result.set(key, seriesCapByKey.get(`${p.seriesId}:${p.tierId}`)!);
    } else {
      result.set(key, null);
    }
  }
  return result;
}

/**
 * Confirmed-registration counts grouped by (event, tier), one query.
 * A missing key means zero. Pass `tx` to run as part of a caller's
 * transaction — see {@link getEffectiveCapacities}.
 */
export async function getConfirmedCounts(
  eventIds: number[],
  tierIds: number[],
  dbOrTx: DbOrTx = db,
): Promise<Map<string, number>> {
  if (eventIds.length === 0 || tierIds.length === 0) return new Map();
  const rows = await countConfirmedByEventAndTier(dbOrTx, eventIds, tierIds);
  return new Map(rows.map((r) => [capacityKey(r.eventId, r.tierId), r.count]));
}

/**
 * Pending-request counts grouped by (event, tier), one query — the
 * "could still fill up" half of an approval tier's fullness alongside
 * {@link getConfirmedCounts}'s "already full" half. A missing key means
 * zero.
 */
export async function getPendingRequestCounts(
  eventIds: number[],
  tierIds: number[],
  dbOrTx: DbOrTx = db,
): Promise<Map<string, number>> {
  if (eventIds.length === 0 || tierIds.length === 0) return new Map();
  const rows = await countPendingByEventAndTier(dbOrTx, eventIds, tierIds);
  return new Map(rows.map((r) => [capacityKey(r.eventId, r.tierId), r.count]));
}

/**
 * Single-pair wrapper over {@link getEffectiveCapacities}. Pass `tx` to run
 * as part of a caller's transaction.
 */
export async function getEffectiveTierCapacity(
  eventId: number,
  tierId: number,
  seriesId: number | null,
  dbOrTx: DbOrTx = db,
): Promise<number | null> {
  const capacities = await getEffectiveCapacities(
    [{ eventId, seriesId, tierId }],
    dbOrTx,
  );
  return capacities.get(capacityKey(eventId, tierId)) ?? null;
}

/**
 * Whether registration for this (event, tier) pair is open. Unlike capacity,
 * there's no series-level default to fall back to — an event_tier_settings
 * row's registrationOpen wins when present, otherwise it's open by default.
 * Pass `tx` to run as part of a caller's transaction.
 */
export async function getEffectiveTierRegistrationOpen(
  eventId: number,
  tierId: number,
  dbOrTx: DbOrTx = db,
): Promise<boolean> {
  const row = await findEventTierSetting(dbOrTx, eventId, tierId);
  return row?.registrationOpen ?? true;
}

/**
 * Serializes capacity decisions for one (event, tier): takes a
 * transaction-scoped Postgres advisory lock, released automatically when the
 * surrounding transaction ends. Every code path that checks a tier's
 * capacity and then claims a spot (a new RSVP, a waitlist promotion) calls
 * this first, inside the same transaction as its claim, so two of them can
 * never both see the last free spot. It must be called on a transaction
 * handle — a lock taken outside one is released immediately.
 */
export async function lockTierCapacity(
  eventId: number,
  tierId: number,
  tx: Tx,
): Promise<void> {
  await lockPgAdvisory(tx, `tier_capacity:${eventId}:${tierId}`);
}

/**
 * How many spots in an (event, tier) are taken: confirmed registrations plus
 * `awaiting_payment` holds that haven't expired yet. A live hold reserves
 * its spot exactly like a confirmed registration does — otherwise two
 * concurrent checkouts could both pass a capacity check for the same last
 * spot (docs/capacity-holds-design.md). An expired hold stops counting even
 * before the cron sweep cancels it.
 */
export async function countHeldSpots(
  eventId: number,
  tierId: number,
  now: Date,
  dbOrTx: DbOrTx = db,
): Promise<number> {
  return countConfirmedAndHeld(dbOrTx, eventId, tierId, now);
}
