import { withPgAdvisoryLock } from "@ballast-js/database";
import { db, type DbOrTx } from "~/lib/db";
import { eventTierFields, registrationTiers } from "~/lib/db/schema";
import { capacityKey } from "~/lib/events/capacity.server";
import { PERFORMER_TIER_SLUG } from "~/lib/events/tierSlugs";
import {
  eventTierFieldStore,
  registrationTierFieldStore,
  seriesTierFieldStore,
  type TierFieldRow,
} from "~/lib/events/tierFieldStore.server";
import {
  findSeriesById,
  listSeriesTiersBySlug,
} from "~/lib/repositories/eventSeries.server";
import {
  deleteTier,
  findMaxTierSortOrder,
  findTierBySlug,
  insertTier,
  listApprovalTiersOfCategory,
  listPublicTiersOfCategory,
  listTiersOfCategory,
  updateTier,
} from "~/lib/repositories/registrationTiers.server";
import {
  insertEventTierFields,
  listFieldsAcrossEvents,
  listTierIdsWithEventFields,
} from "~/lib/repositories/eventTierFields.server";
import {
  insertSeriesTierFields,
  listAllFieldsOfSeries,
} from "~/lib/repositories/seriesTierFields.server";

/**
 * Batched performer-tier lookup: one query joining series → category →
 * performer tier, instead of two queries per series. Series with no
 * category (or whose category has no performer tier) are absent from the
 * returned map.
 */
export async function getPerformerTiersForSeries(
  seriesIds: number[],
  dbOrTx: DbOrTx = db,
): Promise<Map<number, typeof registrationTiers.$inferSelect>> {
  if (seriesIds.length === 0) return new Map();
  const rows = await listSeriesTiersBySlug(
    dbOrTx,
    seriesIds,
    PERFORMER_TIER_SLUG,
  );
  return new Map(rows.map((r) => [r.seriesId, r.tier]));
}

/**
 * The performer tier of a category, if it has one. This is the form to reach
 * for when all you have is a category — e.g. a standalone event, which has no
 * series to go through. A null/undefined category yields null.
 */
export async function getPerformerTierForCategory(
  categoryId: number | null | undefined,
  dbOrTx: DbOrTx = db,
): Promise<typeof registrationTiers.$inferSelect | null> {
  if (categoryId == null) return null;
  return (
    (await findTierBySlug(dbOrTx, categoryId, PERFORMER_TIER_SLUG)) ?? null
  );
}

/** Single-series wrapper over {@link getPerformerTiersForSeries}. */
export async function getPerformerTierForSeries(
  seriesId: number,
  dbOrTx: DbOrTx = db,
): Promise<typeof registrationTiers.$inferSelect | null> {
  const series = await findSeriesById(dbOrTx, seriesId);
  return getPerformerTierForCategory(series?.categoryId, dbOrTx);
}

export async function getPublicRegistrationTiers(
  categoryId: number | null | undefined,
  dbOrTx: DbOrTx = db,
): Promise<(typeof registrationTiers.$inferSelect)[]> {
  if (categoryId == null) return [];
  return listPublicTiersOfCategory(dbOrTx, categoryId);
}

/**
 * Every approval-required tier of a category — not just the one slugged
 * "performer" (see {@link getPerformerTierForCategory}) — for the admin
 * request-review dashboards (#171). Unlike {@link getPublicRegistrationTiers}
 * this doesn't filter on `isPublic`: a host reviewing applications needs to
 * see requests against a tier even if it's since been hidden from the
 * public apply flow.
 */
export async function getApprovalTiersForCategory(
  categoryId: number | null | undefined,
  dbOrTx: DbOrTx = db,
): Promise<(typeof registrationTiers.$inferSelect)[]> {
  if (categoryId == null) return [];
  return listApprovalTiersOfCategory(dbOrTx, categoryId);
}

/**
 * Batched form of the category-level questions an applicant answers when
 * applying to a tier — what the apply form renders, in admin-configured
 * order — for a view spanning several tiers at once (e.g. an admin
 * dashboard listing requests against every approval-required tier of a
 * category), one query instead of one per tier. A tier absent from the
 * returned map has no fields configured.
 */
export async function getRegistrationTierFieldsForTiers(
  tierIds: number[],
  dbOrTx: DbOrTx = db,
): Promise<Map<number, TierFieldRow[]>> {
  return registrationTierFieldStore.getForTiers(undefined, tierIds, dbOrTx);
}

/**
 * A series' own copy of a tier's application/RSVP fields (#178) — seeded
 * from the category's registrationTierFields when the series was created
 * (see {@link copyCategoryTierFieldsToSeries}) and independently edited from
 * then on, so a recurring series can permanently diverge from its category's
 * default questions without affecting any other series.
 */
export async function getSeriesTierFields(
  seriesId: number,
  tierId: number,
  dbOrTx: DbOrTx = db,
): Promise<TierFieldRow[]> {
  return seriesTierFieldStore.getForTier(seriesId, tierId, dbOrTx);
}

/** Batched form of {@link getSeriesTierFields} across a series' tiers. */
export async function getSeriesTierFieldsForTiers(
  seriesId: number,
  tierIds: number[],
  dbOrTx: DbOrTx = db,
): Promise<Map<number, TierFieldRow[]>> {
  return seriesTierFieldStore.getForTiers(seriesId, tierIds, dbOrTx);
}

/**
 * An event's own copy of a tier's application/RSVP fields (#178) — seeded
 * at event-materialization time from its series' seriesTierFields, or a
 * standalone event's category-level registrationTierFields (see
 * {@link copySeriesTierFieldsToEvent} / {@link copyCategoryTierFieldsToEvent})
 * and independently edited from then on. This is what every apply/RSVP read
 * site resolves against — there's no fallback at read time, since the copy
 * already happened at creation.
 */
export async function getEventTierFields(
  eventId: number,
  tierId: number,
  dbOrTx: DbOrTx = db,
): Promise<TierFieldRow[]> {
  return eventTierFieldStore.getForTier(eventId, tierId, dbOrTx);
}

/**
 * Single-event, multiple-tiers form of {@link getEventTierFields}, keyed by
 * tierId — the form a loader scoped to one event wants.
 */
export async function getEventTierFieldsForTiers(
  eventId: number,
  tierIds: number[],
  dbOrTx: DbOrTx = db,
): Promise<Map<number, TierFieldRow[]>> {
  return eventTierFieldStore.getForTiers(eventId, tierIds, dbOrTx);
}

/**
 * Multi-event, multi-tier form of {@link getEventTierFields} for a view
 * spanning several events at once (e.g. a roster/dashboard listing
 * registrations across many dates) — one query instead of one per
 * (event, tier) pair. Keys of the returned map come from capacityKey().
 */
export async function getEventTierFieldsForPairs(
  pairs: { eventId: number; tierId: number }[],
  dbOrTx: DbOrTx = db,
): Promise<Map<string, (typeof eventTierFields.$inferSelect)[]>> {
  const result = new Map<string, (typeof eventTierFields.$inferSelect)[]>();
  if (pairs.length === 0) return result;

  const eventIds = [...new Set(pairs.map((p) => p.eventId))];
  const tierIds = [...new Set(pairs.map((p) => p.tierId))];

  const rows = await listFieldsAcrossEvents(dbOrTx, eventIds, tierIds);
  for (const row of rows) {
    const key = capacityKey(row.eventId, row.tierId);
    const list = result.get(key) ?? [];
    list.push(row);
    result.set(key, list);
  }
  return result;
}

/** The copyable columns off a source field row — everything but its own id/container scope/timestamps. */
function fieldColumnsFrom(field: TierFieldRow) {
  return {
    slug: field.slug,
    label: field.label,
    description: field.description,
    fieldType: field.fieldType,
    role: field.role,
    required: field.required,
    sortOrder: field.sortOrder,
  };
}

/**
 * Copies a category's tiers' registrationTierFields into a newly-created
 * series' own seriesTierFields, one row set per tier — the starting point a
 * series independently edits from then on (#178). A tier with no
 * category-level fields configured is simply skipped.
 */
export async function copyCategoryTierFieldsToSeries(
  categoryId: number,
  seriesId: number,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  const tiers = await listTiersOfCategory(dbOrTx, categoryId);
  if (tiers.length === 0) return;

  const fieldsByTier = await registrationTierFieldStore.getForTiers(
    undefined,
    tiers.map((tier) => tier.id),
    dbOrTx,
  );
  const rows = tiers.flatMap((tier) =>
    (fieldsByTier.get(tier.id) ?? []).map((field) => ({
      seriesId,
      tierId: tier.id,
      ...fieldColumnsFrom(field),
    })),
  );
  if (rows.length === 0) return;

  await insertSeriesTierFields(dbOrTx, rows);
}

/**
 * Copies a series' seriesTierFields into a newly-materialized event's own
 * eventTierFields, one row set per tier — the starting point a host
 * independently edits from then on (#178). Idempotent per tier: a tier the
 * event already has rows for (e.g. a reschedule racing this call) is left
 * alone rather than duplicated. Reads seriesTierFields directly rather than
 * through seriesTierFieldStore, since it wants every tier the series has
 * fields for at once — the store's reads are keyed off an already-known set
 * of tierIds, which is exactly what this function doesn't have yet.
 */
export async function copySeriesTierFieldsToEvent(
  seriesId: number,
  eventId: number,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  const [seriesFields, existingEventFields] = await Promise.all([
    listAllFieldsOfSeries(dbOrTx, seriesId),
    listTierIdsWithEventFields(dbOrTx, eventId),
  ]);
  const alreadyCopiedTierIds = new Set(
    existingEventFields.map((f) => f.tierId),
  );

  const rows = seriesFields
    .filter((field) => !alreadyCopiedTierIds.has(field.tierId))
    .map((field) => ({
      eventId,
      tierId: field.tierId,
      ...fieldColumnsFrom(field),
    }));
  if (rows.length === 0) return;

  await insertEventTierFields(dbOrTx, rows);
}

/**
 * Copies a category's tiers' registrationTierFields directly into a
 * newly-created standalone event's own eventTierFields — the equivalent of
 * {@link copySeriesTierFieldsToEvent} for an event with no series to copy
 * through.
 */
export async function copyCategoryTierFieldsToEvent(
  categoryId: number,
  eventId: number,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  const tiers = await listTiersOfCategory(dbOrTx, categoryId);
  if (tiers.length === 0) return;

  const fieldsByTier = await registrationTierFieldStore.getForTiers(
    undefined,
    tiers.map((tier) => tier.id),
    dbOrTx,
  );
  const rows = tiers.flatMap((tier) =>
    (fieldsByTier.get(tier.id) ?? []).map((field) => ({
      eventId,
      tierId: tier.id,
      ...fieldColumnsFrom(field),
    })),
  );
  if (rows.length === 0) return;

  await insertEventTierFields(dbOrTx, rows);
}

/** Appends a registration tier to a category, after its existing tiers. */
export async function addCategoryTier(
  categoryId: number,
  tier: {
    slug: string;
    name: string;
    requiresApproval: boolean;
    isPublic: boolean;
    showNamesOnCards?: boolean;
  },
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await withPgAdvisoryLock(
    dbOrTx,
    `registration_tiers:${categoryId}`,
    async (tx) => {
      const last = await findMaxTierSortOrder(tx, categoryId);

      await insertTier(tx, {
        categoryId,
        ...tier,
        sortOrder: last !== null ? last + 1 : 0,
      });
    },
  );
}

export async function deleteCategoryTier(
  tierId: number,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await deleteTier(dbOrTx, tierId);
}

/**
 * Applies per-tier edits to a category's tiers. The tier's flags
 * are category-wide (no per-series/event override — see #291), so this is
 * the only place they're editable after creation.
 */
export async function updateCategoryTiers(
  updates: {
    tierId: number;
    values: Partial<typeof registrationTiers.$inferInsert>;
  }[],
  dbOrTx: DbOrTx = db,
): Promise<void> {
  // Atomic: a failure partway through must not leave only some of the tiers
  // updated.
  await dbOrTx.transaction(async (tx) => {
    for (const { tierId, values } of updates) {
      await updateTier(tx, tierId, values);
    }
  });
}
