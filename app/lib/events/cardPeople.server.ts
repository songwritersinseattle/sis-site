import { db, type DbOrTx } from "~/lib/db";
import { getEventRosters } from "~/lib/events/roster.server";
import { listConfirmedNames } from "~/lib/repositories/registrations.server";
import { listHostNames } from "~/lib/repositories/eventHosts.server";
import { listNameShowingTiers } from "~/lib/repositories/registrationTiers.server";

/** The people an event card names. */
export type CardPeople = {
  hosts: string[];
  /** In the category's tier order; tiers with nobody to name are left out. */
  lineups: { tierId: number; tierName: string; names: string[] }[];
};

type CardEvent = {
  categoryId: number | null;
  event: { eventId: number };
};

/**
 * Hosts and lineups for a batch of listed events, keyed by event id. A tier is
 * named when it has "show names on cards" on, and who sees the names follows
 * the event page: an approval tier's lineup is public, under the name each
 * person applied with, while people who simply RSVP'd are named only to
 * signed-in members.
 */
export async function getCardPeople(
  rows: CardEvent[],
  viewerId: string | null | undefined,
  dbOrTx: DbOrTx = db,
): Promise<Record<number, CardPeople>> {
  const eventIds = rows.map(({ event }) => event.eventId);
  if (eventIds.length === 0) return {};
  const categoryIds = [
    ...new Set(rows.flatMap(({ categoryId }) => categoryId ?? [])),
  ];

  const hosts = await listHostNames(dbOrTx, eventIds);

  const tiers = await listNameShowingTiers(dbOrTx, categoryIds);

  /** Names by tier id, then by event id. */
  const names = new Map<number, Map<number, string[]>>();
  for (const tier of tiers.filter((t) => t.requiresApproval)) {
    const rosters = await getEventRosters(eventIds, tier.id, dbOrTx);
    names.set(
      tier.id,
      new Map(
        [...rosters].map(([eventId, entries]) => [
          eventId,
          // "—" stands for a roster entry with no name on record.
          entries.map((entry) => entry.name).filter((name) => name !== "—"),
        ]),
      ),
    );
  }

  const rsvpTierIds = viewerId
    ? tiers.filter((t) => !t.requiresApproval).map((t) => t.id)
    : [];
  if (rsvpTierIds.length > 0) {
    const attendees = await listConfirmedNames(dbOrTx, eventIds, rsvpTierIds);
    for (const { eventId, tierId, name } of attendees) {
      const byEvent = names.get(tierId) ?? new Map<number, string[]>();
      names.set(tierId, byEvent);
      byEvent.set(eventId, [...(byEvent.get(eventId) ?? []), name]);
    }
  }

  return Object.fromEntries(
    eventIds.map((eventId) => [
      eventId,
      {
        hosts: hosts
          .filter((host) => host.eventId === eventId)
          .map((host) => host.name),
        lineups: tiers.flatMap((tier) => {
          const named = names.get(tier.id)?.get(eventId) ?? [];
          return named.length > 0
            ? [{ tierId: tier.id, tierName: tier.name, names: named }]
            : [];
        }),
      },
    ]),
  );
}
