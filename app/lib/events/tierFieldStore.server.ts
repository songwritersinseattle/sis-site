import { withPgAdvisoryLock } from "@ballast-js/database";
import { db, type DbOrTx } from "~/lib/db";
import { registrationTierFields } from "~/lib/db/schema";
import { slugify } from "~/lib/slugify";
import {
  deleteEventTierField,
  findMaxEventTierFieldSortOrder,
  insertEventTierFields,
  listEventTierFields,
} from "~/lib/repositories/eventTierFields.server";
import {
  deleteRegistrationTierField,
  findMaxRegistrationTierFieldSortOrder,
  insertRegistrationTierFields,
  listRegistrationTierFields,
} from "~/lib/repositories/registrationTierFields.server";
import {
  deleteSeriesTierField,
  findMaxSeriesTierFieldSortOrder,
  insertSeriesTierFields,
  listSeriesTierFields,
} from "~/lib/repositories/seriesTierFields.server";

// A tier field's own columns, identical across all three levels (see the
// comment above eventTierFields in schema.ts) modulo which container column
// (none/seriesId/eventId) scopes it — no consumer reads that container
// column off an individual field row, so registrationTierFields' shape (the
// narrowest of the three, with no container column at all) doubles as the
// common row type every level's reads return.
export type TierFieldRow = typeof registrationTierFields.$inferSelect;

export type NewTierField = {
  label: string;
  description: string | null;
  fieldType: "text" | "textarea";
  role: "name" | "email" | "url" | null;
  required: boolean;
};

type TierFieldStoreConfig<Scope> = {
  /** Names the (scope, tier) list for withPgAdvisoryLock. */
  listKey: (scope: Scope, tierId: number) => string;
  findForTiers: (
    scope: Scope,
    tierIds: number[],
    dbOrTx: DbOrTx,
  ) => Promise<TierFieldRow[]>;
  maxSortOrder: (
    scope: Scope,
    tierId: number,
    dbOrTx: DbOrTx,
  ) => Promise<number | null>;
  insert: (
    scope: Scope,
    tierId: number,
    row: NewTierField & { slug: string; sortOrder: number },
    dbOrTx: DbOrTx,
  ) => Promise<void>;
  deleteById: (id: number, dbOrTx: DbOrTx) => Promise<void>;
};

/**
 * Builds the get/add/delete set of tier-field functions once, for whichever
 * level's own table (registrationTierFields/seriesTierFields/eventTierFields)
 * the caller wires up in `config` — the three levels are otherwise identical
 * concepts (a tier's own list of application/RSVP question fields) that used
 * to be three hand-copied read/add/delete trios spread across
 * tiers.server.ts, tierSettings.server.ts, and admin/event-categories/tier.tsx.
 *
 * `Scope` is the level's own container id (a seriesId or eventId) — the
 * category level has none, so its instantiation below just ignores it.
 */
function tierFieldStore<Scope>(config: TierFieldStoreConfig<Scope>) {
  async function getForTiers(
    scope: Scope,
    tierIds: number[],
    dbOrTx: DbOrTx = db,
  ): Promise<Map<number, TierFieldRow[]>> {
    if (tierIds.length === 0) return new Map();
    const rows = await config.findForTiers(scope, tierIds, dbOrTx);
    const byTier = new Map<number, TierFieldRow[]>();
    for (const row of rows) {
      const list = byTier.get(row.tierId) ?? [];
      list.push(row);
      byTier.set(row.tierId, list);
    }
    return byTier;
  }

  async function getForTier(
    scope: Scope,
    tierId: number,
    dbOrTx: DbOrTx = db,
  ): Promise<TierFieldRow[]> {
    return (await getForTiers(scope, [tierId], dbOrTx)).get(tierId) ?? [];
  }

  async function addField(
    scope: Scope,
    tierId: number,
    field: NewTierField,
    dbOrTx: DbOrTx = db,
  ): Promise<{ ok: true }> {
    await withPgAdvisoryLock(
      dbOrTx,
      config.listKey(scope, tierId),
      async (tx) => {
        const maxSortOrder = await config.maxSortOrder(scope, tierId, tx);
        await config.insert(
          scope,
          tierId,
          {
            ...field,
            slug: slugify(field.label),
            sortOrder: maxSortOrder !== null ? maxSortOrder + 1 : 0,
          },
          tx,
        );
      },
    );
    return { ok: true };
  }

  async function deleteField(
    id: number,
    dbOrTx: DbOrTx = db,
  ): Promise<{ ok: true }> {
    await config.deleteById(id, dbOrTx);
    return { ok: true };
  }

  return { getForTier, getForTiers, addField, deleteField };
}

export const registrationTierFieldStore = tierFieldStore<undefined>({
  listKey: (_scope, tierId) => `registration_tier_fields:${tierId}`,
  findForTiers: (_scope, tierIds, dbOrTx) =>
    listRegistrationTierFields(dbOrTx, tierIds),
  maxSortOrder: async (_scope, tierId, dbOrTx) => {
    return findMaxRegistrationTierFieldSortOrder(dbOrTx, tierId);
  },
  insert: async (_scope, tierId, row, dbOrTx) => {
    await insertRegistrationTierFields(dbOrTx, [{ tierId, ...row }]);
  },
  deleteById: async (id, dbOrTx) => {
    await deleteRegistrationTierField(dbOrTx, id);
  },
});

export const seriesTierFieldStore = tierFieldStore<number>({
  listKey: (seriesId, tierId) => `series_tier_fields:${seriesId}:${tierId}`,
  findForTiers: (seriesId, tierIds, dbOrTx) =>
    listSeriesTierFields(dbOrTx, seriesId, tierIds),
  maxSortOrder: async (seriesId, tierId, dbOrTx) => {
    return findMaxSeriesTierFieldSortOrder(dbOrTx, seriesId, tierId);
  },
  insert: async (seriesId, tierId, row, dbOrTx) => {
    await insertSeriesTierFields(dbOrTx, [{ seriesId, tierId, ...row }]);
  },
  deleteById: async (id, dbOrTx) => {
    await deleteSeriesTierField(dbOrTx, id);
  },
});

export const eventTierFieldStore = tierFieldStore<number>({
  listKey: (eventId, tierId) => `event_tier_fields:${eventId}:${tierId}`,
  findForTiers: (eventId, tierIds, dbOrTx) =>
    listEventTierFields(dbOrTx, eventId, tierIds),
  maxSortOrder: async (eventId, tierId, dbOrTx) => {
    return findMaxEventTierFieldSortOrder(dbOrTx, eventId, tierId);
  },
  insert: async (eventId, tierId, row, dbOrTx) => {
    await insertEventTierFields(dbOrTx, [{ eventId, tierId, ...row }]);
  },
  deleteById: async (id, dbOrTx) => {
    await deleteEventTierField(dbOrTx, id);
  },
});
