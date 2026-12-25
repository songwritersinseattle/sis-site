import { db, type DbOrTx } from "~/lib/db";
import {
  capacityKey,
  getConfirmedCounts,
  getEffectiveCapacities,
  getEffectiveTierCapacity,
} from "~/lib/events/capacity.server";
import { getEffectiveTierPrices } from "~/lib/events/pricing.server";
import { getPerformerTierForSeries } from "~/lib/events/tiers.server";
import {
  eventTierFieldStore,
  registrationTierFieldStore,
  seriesTierFieldStore,
  type NewTierField,
  type TierFieldRow,
} from "~/lib/events/tierFieldStore.server";
import {
  deleteEventTierSetting,
  findEventTierSetting,
  listSettingsOfEvent,
  updateEventTierSetting,
  upsertEventTierSetting,
} from "~/lib/repositories/eventTierSettings.server";
import {
  findSeriesTierDefault,
  listDefaultsOfSeries,
  upsertSeriesTierDefault,
} from "~/lib/repositories/seriesTierDefaults.server";
import { listTiersOfCategory } from "~/lib/repositories/registrationTiers.server";

export type EventTierSetting = {
  tierId: number;
  name: string;
  slug: string;
  requiresApproval: boolean;
  isPublic: boolean;
  /**
   * The event's own event_tier_settings row, if it has one. Nested rather than
   * a bare `capacity: number | null` because a row whose capacity is null is a
   * deliberate "unlimited for this event" override — not the absence of one.
   *
   * Unlike `capacity`, `price` being null here does *not* mean an explicit
   * override — it means this row has no price override and falls through to
   * `seriesDefaultPrice` (or free), since price is a coalesce rather than a
   * presence-wins field — see pricing.server.ts's getEffectiveTierPrices.
   */
  override: {
    capacity: number | null;
    registrationOpen: boolean;
    price: number | null;
  } | null;
  /** The series default this event inherits when it has no override. */
  seriesDefaultCapacity: number | null;
  /** Cents. The series default price this event inherits when it has no override. */
  seriesDefaultPrice: number | null;
  /** What actually applies right now, per getEffectiveCapacities' precedence. */
  effectiveCapacity: number | null;
  /** Cents; null means free. What actually applies right now, per getEffectiveTierPrices' precedence. */
  effectivePrice: number | null;
  /** Whether registration is open for this tier — true when there's no override. */
  effectiveRegistrationOpen: boolean;
  confirmedCount: number;
};

/**
 * Every registration tier of an event's category, annotated with the capacity
 * that applies to this event and where it comes from — the material a host
 * needs to decide whether to override. Tiers come back in the category's own
 * sortOrder, including non-public ones, since a host managing the event should
 * still be able to set capacity on those.
 */
export async function getEventTierSettings(
  eventId: number,
  seriesId: number | null,
  categoryId: number | null | undefined,
  dbOrTx: DbOrTx = db,
): Promise<EventTierSetting[]> {
  if (categoryId == null) return [];

  const tiers = await listTiersOfCategory(dbOrTx, categoryId);
  if (tiers.length === 0) return [];

  const tierIds = tiers.map((tier) => tier.id);

  const overrides = await listSettingsOfEvent(dbOrTx, eventId);
  const overrideByTierId = new Map(overrides.map((row) => [row.tierId, row]));

  const seriesDefaults =
    seriesId != null ? await listDefaultsOfSeries(dbOrTx, seriesId) : [];
  const seriesDefaultByTierId = new Map(
    seriesDefaults.map((row) => [row.tierId, row.defaultCapacity]),
  );
  const seriesDefaultPriceByTierId = new Map(
    seriesDefaults.map((row) => [row.tierId, row.defaultPrice]),
  );

  const pairs = tierIds.map((tierId) => ({ eventId, seriesId, tierId }));
  const effective = await getEffectiveCapacities(pairs, dbOrTx);
  const effectivePrices = await getEffectiveTierPrices(pairs, dbOrTx);
  const counts = await getConfirmedCounts([eventId], tierIds, dbOrTx);

  return tiers.map((tier) => {
    const override = overrideByTierId.get(tier.id);
    return {
      tierId: tier.id,
      name: tier.name,
      slug: tier.slug,
      requiresApproval: tier.requiresApproval,
      isPublic: tier.isPublic,
      override: override
        ? {
            capacity: override.capacity,
            registrationOpen: override.registrationOpen,
            price: override.price,
          }
        : null,
      seriesDefaultCapacity: seriesDefaultByTierId.get(tier.id) ?? null,
      seriesDefaultPrice: seriesDefaultPriceByTierId.get(tier.id) ?? null,
      effectiveCapacity: effective.get(capacityKey(eventId, tier.id)) ?? null,
      effectivePrice:
        effectivePrices.get(capacityKey(eventId, tier.id)) ?? null,
      effectiveRegistrationOpen: override?.registrationOpen ?? true,
      confirmedCount: counts.get(capacityKey(eventId, tier.id)) ?? 0,
    };
  });
}

/**
 * A series' default capacity for its performer tier — the number a series page
 * means by "max performers", and the value an individual event's override
 * replaces. Null when the series has no performer tier or no default for it.
 */
export async function getSeriesPerformerCapacity(
  seriesId: number,
  dbOrTx: DbOrTx = db,
): Promise<number | null> {
  const tier = await getPerformerTierForSeries(seriesId, dbOrTx);
  if (!tier) return null;

  const row = await findSeriesTierDefault(dbOrTx, seriesId, tier.id);
  return row?.defaultCapacity ?? null;
}

export type SeriesTierSetting = {
  tierId: number;
  name: string;
  requiresApproval: boolean;
  isPublic: boolean;
  showNamesOnCards: boolean;
  defaultCapacity: number | null;
  /** Cents; null means free. */
  defaultPrice: number | null;
};

/**
 * Every registration tier of a series' category, annotated with that
 * series' own default capacity/price for it — the material an admin edits
 * on the series edit page, and what each of the series' events inherits
 * when it has no override (see getEventTierSettings). Generalizes
 * getSeriesPerformerCapacity to any tier, not just the one named "Performer".
 */
export async function getSeriesTierSettings(
  seriesId: number,
  categoryId: number | null | undefined,
  dbOrTx: DbOrTx = db,
): Promise<SeriesTierSetting[]> {
  if (categoryId == null) return [];

  const tiers = await listTiersOfCategory(dbOrTx, categoryId);
  if (tiers.length === 0) return [];

  const defaults = await listDefaultsOfSeries(dbOrTx, seriesId);
  const defaultByTierId = new Map(defaults.map((row) => [row.tierId, row]));

  return tiers.map((tier) => {
    const def = defaultByTierId.get(tier.id);
    return {
      tierId: tier.id,
      name: tier.name,
      requiresApproval: tier.requiresApproval,
      isPublic: tier.isPublic,
      showNamesOnCards: tier.showNamesOnCards,
      defaultCapacity: def?.defaultCapacity ?? null,
      defaultPrice: def?.defaultPrice ?? null,
    };
  });
}

/**
 * Set (or clear, with `capacity: null`) a series' default capacity for one
 * tier — what every event in the series inherits unless it overrides it (see
 * setEventTierCapacity). Any existing defaultPrice on the row is left alone.
 */
export async function setSeriesTierCapacity(
  seriesId: number,
  tierId: number,
  capacity: number | null,
  dbOrTx: DbOrTx = db,
): Promise<{ ok: true }> {
  await upsertSeriesTierDefault(dbOrTx, seriesId, tierId, {
    defaultCapacity: capacity,
  });

  return { ok: true };
}

/**
 * Set (or clear, with `price: null`) a series' default price for one tier —
 * cents, what every event in the series inherits unless it overrides it (see
 * setEventTierPrice). Any existing defaultCapacity on the row is left alone.
 */
export async function setSeriesTierPrice(
  seriesId: number,
  tierId: number,
  price: number | null,
  dbOrTx: DbOrTx = db,
): Promise<{ ok: true }> {
  await upsertSeriesTierDefault(dbOrTx, seriesId, tierId, {
    defaultPrice: price,
  });

  return { ok: true };
}

/**
 * Give this event its own capacity for one tier, overriding whatever the
 * series default would be. A null capacity is meaningful here: it means
 * "unlimited for this event", which is different from having no override at
 * all — see {@link clearEventTierCapacity} for that. Any existing
 * registrationOpen value on the row is left alone.
 */
export async function setEventTierCapacity(
  eventId: number,
  tierId: number,
  capacity: number | null,
  dbOrTx: DbOrTx = db,
): Promise<{ ok: true }> {
  await upsertEventTierSetting(
    dbOrTx,
    { eventId, tierId, capacity },
    { capacity },
  );

  return { ok: true };
}

/**
 * Drop this event's override for one tier so it inherits the series default
 * again (or unlimited, for a standalone event with no series to inherit from).
 * If the tier is explicitly closed, the row has to stay to keep that — so
 * this just nulls out the capacity instead of deleting it.
 */
export async function clearEventTierCapacity(
  eventId: number,
  tierId: number,
  dbOrTx: DbOrTx = db,
): Promise<{ ok: true }> {
  const existing = await findEventTierSetting(dbOrTx, eventId, tierId);

  if (existing && !existing.registrationOpen) {
    await updateEventTierSetting(dbOrTx, eventId, tierId, {
      capacity: null,
    });
    return { ok: true };
  }

  await deleteEventTierSetting(dbOrTx, eventId, tierId);

  return { ok: true };
}

/**
 * Open or close registration for one tier of this event. Any existing
 * capacity override on the row is left alone. A fresh row (no prior
 * override) snapshots the currently effective capacity — inherited from the
 * series default, or unlimited — so closing a tier doesn't silently reset its
 * capacity to unlimited the moment a row has to exist to hold the closed
 * flag; see {@link setEventTierCapacity} for the capacity-side equivalent.
 */
export async function setEventTierRegistrationOpen(
  eventId: number,
  tierId: number,
  registrationOpen: boolean,
  seriesId: number | null,
  dbOrTx: DbOrTx = db,
): Promise<{ ok: true }> {
  const capacity = await getEffectiveTierCapacity(
    eventId,
    tierId,
    seriesId,
    dbOrTx,
  );

  await upsertEventTierSetting(
    dbOrTx,
    { eventId, tierId, capacity, registrationOpen },
    { registrationOpen },
  );

  return { ok: true };
}

/**
 * Set (or clear, with `price: null`) this event's price override for one
 * tier — cents, and 0 is a real value meaning "free at this specific level",
 * distinct from `null` meaning "inherit the series default (or free, with no
 * series)". See {@link EventTierSetting.override}'s `price` field and
 * pricing.server.ts's getEffectiveTierPrices for why price coalesces through
 * null rather than a row's mere presence overriding it, unlike capacity.
 *
 * Any existing capacity/registrationOpen override on the row is left alone.
 * A fresh row (no prior override at all) snapshots the currently effective
 * capacity — same reasoning as {@link setEventTierRegistrationOpen} — so
 * creating a row to hold a price override doesn't silently turn into an
 * implicit "unlimited for this event" capacity override too.
 */
export async function setEventTierPrice(
  eventId: number,
  tierId: number,
  price: number | null,
  seriesId: number | null,
  dbOrTx: DbOrTx = db,
): Promise<{ ok: true }> {
  const capacity = await getEffectiveTierCapacity(
    eventId,
    tierId,
    seriesId,
    dbOrTx,
  );

  await upsertEventTierSetting(
    dbOrTx,
    { eventId, tierId, capacity, price },
    { price },
  );

  return { ok: true };
}

export type TierWithFields = {
  tierId: number;
  name: string;
  requiresApproval: boolean;
  isPublic: boolean;
  fields: TierFieldRow[];
};

/**
 * Every registration tier of a category, annotated with `store`'s copy of
 * that tier's application/RSVP fields — shared by getEventTierFieldSettings
 * and getSeriesTierFieldSettings below, which differ only in which level's
 * store (and scope id) they read through.
 */
async function tierFieldSettingsFor(
  store: typeof eventTierFieldStore | typeof seriesTierFieldStore,
  scopeId: number,
  categoryId: number | null | undefined,
  dbOrTx: DbOrTx,
): Promise<TierWithFields[]> {
  if (categoryId == null) return [];

  const tiers = await listTiersOfCategory(dbOrTx, categoryId);
  if (tiers.length === 0) return [];

  const fieldsByTier = await store.getForTiers(
    scopeId,
    tiers.map((tier) => tier.id),
    dbOrTx,
  );

  return tiers.map((tier) => ({
    tierId: tier.id,
    name: tier.name,
    requiresApproval: tier.requiresApproval,
    isPublic: tier.isPublic,
    fields: fieldsByTier.get(tier.id) ?? [],
  }));
}

/**
 * Every registration tier of an event's category, annotated with this
 * event's own copy of that tier's application/RSVP fields (#178) — the
 * material a host edits directly from the event's manage page. Each event
 * gets its own copy at materialization time (see tiers.server.ts's
 * copySeriesTierFieldsToEvent / copyCategoryTierFieldsToEvent) — there's no
 * inherit/override state to track here, just whatever this event's own
 * eventTierFields rows currently say (empty if none, including for a tier
 * added after this event was created).
 */
export async function getEventTierFieldSettings(
  eventId: number,
  categoryId: number | null | undefined,
  dbOrTx: DbOrTx = db,
): Promise<TierWithFields[]> {
  return tierFieldSettingsFor(eventTierFieldStore, eventId, categoryId, dbOrTx);
}

/** Add one field to this event's own field list for a tier. */
export async function addEventTierField(
  eventId: number,
  tierId: number,
  field: NewTierField,
  dbOrTx: DbOrTx = db,
): Promise<{ ok: true }> {
  return eventTierFieldStore.addField(eventId, tierId, field, dbOrTx);
}

export async function deleteEventTierField(
  id: number,
  dbOrTx: DbOrTx = db,
): Promise<{ ok: true }> {
  return eventTierFieldStore.deleteField(id, dbOrTx);
}

/**
 * Every registration tier of a series' category, annotated with that
 * series' own copy of that tier's application/RSVP fields (#178) — the
 * material a host edits directly from the series' manage page. Mirrors
 * {@link getEventTierFieldSettings} one level up the copy chain.
 */
export async function getSeriesTierFieldSettings(
  seriesId: number,
  categoryId: number | null | undefined,
  dbOrTx: DbOrTx = db,
): Promise<TierWithFields[]> {
  return tierFieldSettingsFor(
    seriesTierFieldStore,
    seriesId,
    categoryId,
    dbOrTx,
  );
}

/** Add one field to this series' own field list for a tier. */
export async function addSeriesTierField(
  seriesId: number,
  tierId: number,
  field: NewTierField,
  dbOrTx: DbOrTx = db,
): Promise<{ ok: true }> {
  return seriesTierFieldStore.addField(seriesId, tierId, field, dbOrTx);
}

export async function deleteSeriesTierField(
  id: number,
  dbOrTx: DbOrTx = db,
): Promise<{ ok: true }> {
  return seriesTierFieldStore.deleteField(id, dbOrTx);
}

/** Add one field to a category's own tier field list — the top of the copy chain (#178). */
export async function addRegistrationTierField(
  tierId: number,
  field: NewTierField,
  dbOrTx: DbOrTx = db,
): Promise<{ ok: true }> {
  return registrationTierFieldStore.addField(undefined, tierId, field, dbOrTx);
}

export async function deleteRegistrationTierField(
  id: number,
  dbOrTx: DbOrTx = db,
): Promise<{ ok: true }> {
  return registrationTierFieldStore.deleteField(id, dbOrTx);
}
