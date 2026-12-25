import { getUserPhotoUrls } from "~/lib/userPhotos.server";
import { db, type DbOrTx, type ReadDb } from "~/lib/db";
import { isNotificationEnabled } from "~/lib/notifications.server";
import type { NotificationType } from "~/lib/notifications";
import {
  deleteEventHost,
  findAnyEventHostingOfUser,
  findEventHost,
  insertEventHost,
  insertEventHostsIfAbsent,
  listHostsOfEvent,
} from "~/lib/repositories/eventHosts.server";
import {
  deleteSeriesHost,
  findAnySeriesHostingOfUser,
  findSeriesHost,
  insertSeriesHost,
  listHostsOfSeries,
} from "~/lib/repositories/eventSeriesHosts.server";
import { findUserByEmail } from "~/lib/repositories/user.server";

export type EventHost = {
  userId: string;
  name: string;
  email: string;
  image: string | null;
  bio: string | null;
};

type HostFunctionsConfig = {
  getHosts: (
    scopeId: number,
    dbOrTx: DbOrTx,
  ) => Promise<Omit<EventHost, "image">[]>;
  hasHost: (
    scopeId: number,
    userId: string,
    dbOrTx: DbOrTx,
  ) => Promise<boolean>;
  insertHost: (
    scopeId: number,
    userId: string,
    dbOrTx: DbOrTx,
  ) => Promise<void>;
  deleteHost: (
    scopeId: number,
    userId: string,
    dbOrTx: DbOrTx,
  ) => Promise<void>;
};

/**
 * Builds the get/is/add/remove set of host functions once, for whichever
 * scope's own table (`eventHosts`/`eventSeriesHosts`) the caller wires up in
 * `config` — event and series hosting are otherwise identical concepts (a
 * row joining a user to a scope), and used to be two hand-copied halves of
 * this file that could silently drift from each other.
 */
function hostFunctionsFor(config: HostFunctionsConfig) {
  async function getHosts(
    scopeId: number,
    dbOrTx: DbOrTx = db,
  ): Promise<EventHost[]> {
    const hosts = await config.getHosts(scopeId, dbOrTx);
    const photos = await getUserPhotoUrls(
      hosts.map((host) => host.userId),
      dbOrTx,
      "large",
    );
    return hosts.map((host) => ({
      ...host,
      image: photos.get(host.userId) ?? null,
    }));
  }

  async function isHost(
    scopeId: number,
    userId: string,
    dbOrTx: DbOrTx = db,
  ): Promise<boolean> {
    return config.hasHost(scopeId, userId, dbOrTx);
  }

  async function addHostByEmail(
    scopeId: number,
    email: string,
    dbOrTx: DbOrTx = db,
  ): Promise<{ ok: true } | { error: string }> {
    const targetUser = await findUserByEmail(dbOrTx, email);
    if (!targetUser) {
      return { error: `No account found with email ${email}` };
    }

    // Fail loud: the unique index on (scopeId, userId) throws if this user
    // is already a host rather than silently no-op'ing a duplicate add.
    await config.insertHost(scopeId, targetUser.id, dbOrTx);
    return { ok: true };
  }

  async function addHostByUserId(
    scopeId: number,
    userId: string,
    dbOrTx: DbOrTx = db,
  ): Promise<{ ok: true }> {
    // Fail loud on both the userId foreign key and the (scopeId, userId)
    // unique index rather than pre-checking either — the only caller is the
    // user-search typeahead (AddHostForm), which only ever has a userId that
    // existed at search time, so there's no "no such account" branch to
    // return here the way addHostByEmail needs.
    await config.insertHost(scopeId, userId, dbOrTx);
    return { ok: true };
  }

  /**
   * Adds a host by whichever of userId/email the caller has — the add-host
   * typeahead (AddHostForm) submits a userId once someone's been picked
   * from search results; email stays available for anything (tests,
   * scripts) that already knows the exact address (#269).
   */
  async function addHost(
    scopeId: number,
    target: { userId: string } | { email: string },
    dbOrTx: DbOrTx = db,
  ): Promise<{ ok: true } | { error: string }> {
    if ("userId" in target) {
      return addHostByUserId(scopeId, target.userId, dbOrTx);
    }
    return addHostByEmail(scopeId, target.email, dbOrTx);
  }

  async function removeHost(
    scopeId: number,
    userId: string,
    dbOrTx: DbOrTx = db,
  ): Promise<{ ok: true }> {
    await config.deleteHost(scopeId, userId, dbOrTx);
    return { ok: true };
  }

  return {
    getHosts,
    isHost,
    addHostByEmail,
    addHostByUserId,
    addHost,
    removeHost,
  };
}

function toEventHost<T extends { id: string }>({ user }: { user: T }) {
  const { id, ...rest } = user;
  return { userId: id, ...rest };
}

const eventHostFns = hostFunctionsFor({
  getHosts: (eventId, dbOrTx) =>
    listHostsOfEvent(dbOrTx, eventId).then((rows) => rows.map(toEventHost)),
  hasHost: async (eventId, userId, dbOrTx) =>
    (await findEventHost(dbOrTx, eventId, userId)) != null,
  insertHost: async (eventId, userId, dbOrTx) => {
    await insertEventHost(dbOrTx, { eventId, userId });
  },
  deleteHost: async (eventId, userId, dbOrTx) => {
    await deleteEventHost(dbOrTx, eventId, userId);
  },
});

export const getEventHosts = eventHostFns.getHosts;
export const isEventHost = eventHostFns.isHost;
export const addEventHostByEmail = eventHostFns.addHostByEmail;
export const addEventHostByUserId = eventHostFns.addHostByUserId;
export const addEventHost = eventHostFns.addHost;
export const removeEventHost = eventHostFns.removeHost;

/**
 * Event hosts eligible for a given host-activity notification type (RSVP,
 * cancellation, waitlist promotion) — excludes hosts who've turned that
 * notification type off in their profile.
 */
export async function getNotifiableEventHosts(
  eventId: number,
  type: NotificationType,
  dbOrTx: DbOrTx = db,
): Promise<EventHost[]> {
  const hosts = await getEventHosts(eventId, dbOrTx);
  const enabled = await Promise.all(
    hosts.map((host) => isNotificationEnabled(host.userId, type, dbOrTx)),
  );
  return hosts.filter((_host, i) => enabled[i]);
}

const seriesHostFns = hostFunctionsFor({
  getHosts: (seriesId, dbOrTx) =>
    listHostsOfSeries(dbOrTx, seriesId).then((rows) => rows.map(toEventHost)),
  hasHost: async (seriesId, userId, dbOrTx) =>
    (await findSeriesHost(dbOrTx, seriesId, userId)) != null,
  insertHost: async (seriesId, userId, dbOrTx) => {
    await insertSeriesHost(dbOrTx, { seriesId, userId });
  },
  deleteHost: async (seriesId, userId, dbOrTx) => {
    await deleteSeriesHost(dbOrTx, seriesId, userId);
  },
});

export const getSeriesHosts = seriesHostFns.getHosts;
export const isSeriesHost = seriesHostFns.isHost;
export const addSeriesHostByEmail = seriesHostFns.addHostByEmail;
export const addSeriesHostByUserId = seriesHostFns.addHostByUserId;
export const addSeriesHost = seriesHostFns.addHost;
export const removeSeriesHost = seriesHostFns.removeHost;

/**
 * Whether this user hosts at least one event or series, anywhere — unlike
 * isEventHost/isSeriesHost, not scoped to one event/series. Used to grant a
 * coarser trust tier than site-wide admin (e.g. api/user-search.ts's
 * loosened access, #269): hosting something at all implies a level of
 * trustedness worth more than a plain member's, even without knowing which
 * event/series a given caller might want the permission for.
 */
export async function isAnyHost(
  userId: string,
  dbOrTx: ReadDb = db,
): Promise<boolean> {
  const [eventHost, seriesHost] = await Promise.all([
    findAnyEventHostingOfUser(dbOrTx, userId),
    findAnySeriesHostingOfUser(dbOrTx, userId),
  ]);
  return eventHost != null || seriesHost != null;
}

/**
 * Copies a series' current hosts onto a newly-materialized event as
 * per-event hosts, so they show up (and can be removed independently of the
 * series) on that event's own hosts list. Safe to call unconditionally after
 * any insert-or-update of an event row — onConflictDoNothing here isn't
 * papering over a bad write, it's making this idempotent so callers don't
 * need to first determine whether the event row was actually new.
 */
export async function copySeriesHostsToEvent(
  seriesId: number,
  eventId: number,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  const hosts = await getSeriesHosts(seriesId, dbOrTx);
  if (hosts.length === 0) return;

  await insertEventHostsIfAbsent(
    dbOrTx,
    hosts.map((host) => ({ eventId, userId: host.userId })),
  );
}
