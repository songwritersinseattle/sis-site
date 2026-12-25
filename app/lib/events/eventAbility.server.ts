/**
 * Abilities for one event or one series: hosting, capability grants and
 * category defaults. The design and its reasons are in agent-docs/decisions.md
 * ("Event and series abilities"); how to ask is in agent-docs/authorization.md.
 *
 * An ability here is built on demand for the resource a route is already
 * looking at, from the request's own ability plus rules limited to that
 * resource, so a host answers `canOne` for their event and `false` for
 * `canAll`. The rule for who qualifies lives once, as an `AccessPolicy`, and is
 * read by both the ability (one user) and the reviewer enumeration (every
 * user), so the two cannot drift.
 */
import type { RouterContextProvider } from "react-router";
import { db, type DbOrTx } from "~/lib/db";
import { type Capability } from "~/lib/db/schema";
import { extendAbility, type AppAbility } from "~/lib/abilities";
import { assertCanOne, buildAbility, getAbility } from "~/lib/ability.server";
import { userContext } from "~/lib/auth-context";
import { loadEvent } from "~/lib/events/loadEvent.server";
import {
  getEventHosts,
  getSeriesHosts,
  isEventHost,
  isSeriesHost,
  type EventHost,
} from "~/lib/events/hosts.server";
import { hasCapabilityGrant } from "~/lib/events/capabilityGrants.server";
import {
  listGrantsCovering,
  type CapabilityGrantScope,
} from "~/lib/repositories/capabilityGrants.server";
import { findCategoryById } from "~/lib/repositories/eventCategories.server";
import { isNotificationEnabled } from "~/lib/notifications.server";
import type { NotificationType } from "~/lib/notifications";
import { getUserPhotoUrls } from "~/lib/userPhotos.server";
import type { UserLike } from "~/lib/abilities";
import { findRequestById } from "~/lib/repositories/registrationRequests.server";
import { findSeriesById } from "~/lib/repositories/eventSeries.server";
import { findConfirmedRegistration } from "~/lib/repositories/registrations.server";

type CurrentUser = UserLike & { id: string };

// ── who qualifies ─────────────────────────────────────────────────────────────

/**
 * Who qualifies for one capability on one event or series, as data: anyone
 * holding the capability at a scope that covers it, plus (when `hosts` is set)
 * the hosts named there. The site-admin roles qualify for everything and are
 * not part of the policy.
 */
type AccessPolicy = {
  capability: Capability;
  scope: CapabilityGrantScope;
  hosts: { eventId?: number; seriesId?: number | null } | null;
};

type EventFacts = {
  eventId: number;
  seriesId: number | null;
  categoryId: number | null;
  hostReviewDefault: "allowed" | "restricted" | null;
};

async function loadEventFacts(
  eventId: number,
  dbOrTx: DbOrTx,
): Promise<EventFacts | null> {
  const loaded = await loadEvent(eventId, dbOrTx);
  if (!loaded) return null;
  const categoryId = loaded.effective.categoryId ?? null;
  const category = categoryId
    ? await findCategoryById(dbOrTx, categoryId)
    : null;
  return {
    eventId,
    seriesId: loaded.event.seriesId ?? null,
    categoryId,
    hostReviewDefault: category?.hostReviewDefault ?? null,
  };
}

/**
 * Managing an event: an explicit `manage_events` grant covering it, or hosting
 * it or its series. Hosting always counts, unlike review's category default.
 */
const manageEventPolicy = (facts: EventFacts): AccessPolicy => ({
  capability: "manage_events",
  scope: {
    categoryId: facts.categoryId,
    seriesId: facts.seriesId,
    eventId: facts.eventId,
  },
  hosts: { eventId: facts.eventId, seriesId: facts.seriesId },
});

/**
 * Reviewing an event's applications: an explicit `review_applications` grant,
 * or hosting it or its series, but only when the category lets hosts review
 * (`hostReviewDefault`; Showcase restricts it).
 */
const reviewEventPolicy = (facts: EventFacts): AccessPolicy => ({
  capability: "review_applications",
  scope: {
    categoryId: facts.categoryId,
    seriesId: facts.seriesId,
    eventId: facts.eventId,
  },
  hosts:
    facts.hostReviewDefault !== "restricted"
      ? { eventId: facts.eventId, seriesId: facts.seriesId }
      : null,
});

/** Managing a series: a grant covering it or its category, or hosting it. */
const manageSeriesPolicy = (series: {
  id: number;
  categoryId: number | null;
}): AccessPolicy => ({
  capability: "manage_events",
  scope: { categoryId: series.categoryId, seriesId: series.id },
  hosts: { seriesId: series.id },
});

async function userQualifies(
  policy: AccessPolicy,
  userId: string,
  dbOrTx: DbOrTx,
): Promise<boolean> {
  if (
    await hasCapabilityGrant(userId, policy.capability, policy.scope, dbOrTx)
  ) {
    return true;
  }
  const { hosts } = policy;
  if (!hosts) return false;
  if (
    hosts.eventId != null &&
    (await isEventHost(hosts.eventId, userId, dbOrTx))
  ) {
    return true;
  }
  return (
    hosts.seriesId != null &&
    (await isSeriesHost(hosts.seriesId, userId, dbOrTx))
  );
}

// ── abilities ─────────────────────────────────────────────────────────────────

/**
 * The user's ability for one event: their request-wide ability plus
 * `manage` on this event (and cancelling its registrations), `review` of
 * requests for it, and `read` of its online details, when they qualify.
 * Pass the transaction to check inside one.
 */
export async function buildEventAbility(
  user: CurrentUser | null | undefined,
  eventId: number,
  dbOrTx: DbOrTx = db,
): Promise<AppAbility> {
  const base = await buildAbility(user, dbOrTx);
  return withEventRules(base, user, eventId, dbOrTx);
}

async function withEventRules(
  base: AppAbility,
  user: CurrentUser | null | undefined,
  eventId: number,
  dbOrTx: DbOrTx,
): Promise<AppAbility> {
  if (!user) return base;
  // A site admin already holds all of these for every event; skip the lookups.
  if (
    base.canAll("manage", "Event") &&
    base.canAll("review", "RegistrationRequest") &&
    base.canAll("read", "OnlineDetails")
  ) {
    return base;
  }

  const facts = await loadEventFacts(eventId, dbOrTx);
  if (!facts) return base;

  const [canManage, canReview] = await Promise.all([
    userQualifies(manageEventPolicy(facts), user.id, dbOrTx),
    userQualifies(reviewEventPolicy(facts), user.id, dbOrTx),
  ]);
  // The join link (#387) is for whoever manages the event and for confirmed
  // attendees. Waitlisted, awaiting-payment and cancelled registrations
  // don't count. Managers don't need the lookup.
  const canReadOnlineDetails =
    canManage ||
    base.canAll("read", "OnlineDetails") ||
    (await hasConfirmedRegistration(eventId, user.id, dbOrTx));

  return extendAbility(base, ({ can }) => {
    if (canManage) {
      can("manage", "Event", { id: eventId });
      // Cancelling any registration for it, on the member's behalf.
      can("delete", "Registration", { eventId });
    }
    if (canReview) can("review", "RegistrationRequest", { eventId });
    if (canReadOnlineDetails) can("read", "OnlineDetails", { eventId });
  });
}

async function hasConfirmedRegistration(
  eventId: number,
  userId: string,
  dbOrTx: DbOrTx,
): Promise<boolean> {
  const confirmed = await findConfirmedRegistration(dbOrTx, eventId, userId);
  return confirmed != null;
}

/** The user's ability for one series: their request-wide ability plus `manage` on it. */
export async function buildSeriesAbility(
  user: CurrentUser | null | undefined,
  seriesId: number,
  dbOrTx: DbOrTx = db,
): Promise<AppAbility> {
  const base = await buildAbility(user, dbOrTx);
  if (!user || base.canAll("manage", "EventSeries")) return base;

  const series = await findSeriesById(dbOrTx, seriesId);
  if (!series) return base;

  const qualifies = await userQualifies(
    manageSeriesPolicy(series),
    user.id,
    dbOrTx,
  );
  return extendAbility(base, ({ can }) => {
    if (qualifies) can("manage", "EventSeries", { id: seriesId });
  });
}

// One request's abilities for the events and series it has asked about. Keyed
// on the request's context object, so it goes away with the request.
const perRequest = new WeakMap<object, Map<string, Promise<AppAbility>>>();

function memoized(
  context: object,
  key: string,
  build: () => Promise<AppAbility>,
): Promise<AppAbility> {
  let abilities = perRequest.get(context);
  if (!abilities) {
    abilities = new Map();
    perRequest.set(context, abilities);
  }
  let ability = abilities.get(key);
  if (!ability) {
    ability = build();
    abilities.set(key, ability);
  }
  return ability;
}

/** The current request's ability for one event, built once per request. */
export function getEventAbility(
  context: Pick<RouterContextProvider, "get" | "set">,
  eventId: number,
): Promise<AppAbility> {
  return memoized(context, `event:${eventId}`, async () =>
    withEventRules(
      await getAbility(context),
      context.get(userContext),
      eventId,
      db,
    ),
  );
}

/** The current request's ability for one series, built once per request. */
export function getSeriesAbility(
  context: Pick<RouterContextProvider, "get" | "set">,
  seriesId: number,
): Promise<AppAbility> {
  return memoized(context, `series:${seriesId}`, () =>
    buildSeriesAbility(context.get(userContext), seriesId),
  );
}

/**
 * Throws a 403 unless the user may review this registration request, which
 * is a rule about its event; a request that doesn't exist is a 403 too.
 */
export async function assertCanReviewRequest(
  user: CurrentUser | null | undefined,
  requestId: number,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  const request = await findRequestById(dbOrTx, requestId);
  if (!request) throw new Response("Forbidden", { status: 403 });
  const ability = await buildEventAbility(user, request.eventId, dbOrTx);
  assertCanOne(ability, "review", "RegistrationRequest", request);
}

// ── enumeration ───────────────────────────────────────────────────────────────

/**
 * Everyone who can currently review this event's applications through
 * something scoped to this event specifically (#186), for notifying the right
 * audience: explicit `review_applications` holders, plus event and series
 * hosts when the category lets hosts review. It reads the same policy the
 * ability does.
 *
 * It leaves out the site-admin roles the ability also honours: mailing every
 * superadmin and showcase_request_admin on every application would duplicate
 * the site-wide admin email tierApplicationAction.server.ts already sends on
 * submission.
 */
export async function getEventReviewers(
  eventId: number,
  dbOrTx: DbOrTx = db,
): Promise<EventHost[]> {
  const facts = await loadEventFacts(eventId, dbOrTx);
  if (!facts) return [];
  const policy = reviewEventPolicy(facts);

  const grantRows = await listGrantsCovering(
    dbOrTx,
    policy.capability,
    policy.scope,
  );

  const byUserId = new Map(
    grantRows.map(({ user: { id, ...rest } }) => [
      id,
      { userId: id, ...rest, image: null as string | null },
    ]),
  );

  if (policy.hosts) {
    const { eventId: hostedEventId, seriesId } = policy.hosts;
    const [eventHosts, seriesHosts] = await Promise.all([
      hostedEventId != null
        ? getEventHosts(hostedEventId, dbOrTx)
        : Promise.resolve([]),
      seriesId != null ? getSeriesHosts(seriesId, dbOrTx) : Promise.resolve([]),
    ]);
    for (const host of [...eventHosts, ...seriesHosts]) {
      byUserId.set(host.userId, host);
    }
  }

  const reviewers = [...byUserId.values()];
  const photos = await getUserPhotoUrls(
    reviewers.map((reviewer) => reviewer.userId),
    dbOrTx,
    "large",
  );
  return reviewers.map((reviewer) => ({
    ...reviewer,
    image: photos.get(reviewer.userId) ?? null,
  }));
}

export async function getNotifiableEventReviewers(
  eventId: number,
  type: NotificationType,
  dbOrTx: DbOrTx = db,
): Promise<EventHost[]> {
  const reviewers = await getEventReviewers(eventId, dbOrTx);
  const enabled = await Promise.all(
    reviewers.map((reviewer) =>
      isNotificationEnabled(reviewer.userId, type, dbOrTx),
    ),
  );
  return reviewers.filter((_reviewer, i) => enabled[i]);
}
