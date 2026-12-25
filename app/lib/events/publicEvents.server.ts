import { getBannerUrls } from "~/lib/events/banners.server";
import { and, asc, eq, gte, isNull, lte, ne, or } from "drizzle-orm";
import { db, type DbOrTx } from "~/lib/db";
import { eventSeries, events } from "~/lib/db/schema";
import { effectiveEventInfoFromEvent } from "~/lib/events/effectiveEventInfo";
import {
  CALENDAR_MONTH_PATTERN,
  weeksOfMonth,
} from "~/lib/events/calendarMonth";
import type { CategoryOption } from "~/lib/events/categoryFilter";
import { SHOW_PARAM } from "~/lib/events/showFilter";
import { onlineDetailsFromEffective } from "~/lib/events/onlineDetails";
import {
  capacityKey,
  getConfirmedCounts,
  getEffectiveCapacities,
} from "~/lib/events/capacity.server";
import { ATTENDEE_TIER_SLUG } from "~/lib/events/tierSlugs";
import { getCardPeople, type CardPeople } from "~/lib/events/cardPeople.server";
import { findCategoryBySlug } from "~/lib/repositories/eventCategories.server";
import {
  listPendingRequestEventIdsOfUser,
  userHasPendingRequestCondition,
} from "~/lib/repositories/registrationRequests.server";
import {
  listCategoriesOfEvents,
  listEventsWithSeriesAndCategory,
} from "~/lib/repositories/events.server";
import { eventCategoryIdSql, eventLocalDateSql } from "~/lib/events/eventSql";
import {
  listEventStatusesOfUser,
  userHasRegistrationCondition,
} from "~/lib/repositories/registrations.server";
import { listTiersBySlug } from "~/lib/repositories/registrationTiers.server";

/**
 * Which events the public may see in a listing: not cancelled, published
 * (#226), and — for a series-backed event — in a public series. Needs
 * `eventSeries` left-joined onto `events`. Shared by the upcoming and past
 * event listings so a hidden or cancelled event can't show up in one and not
 * the other.
 */
export function publiclyListedEvent() {
  return and(
    ne(events.status, "cancelled"),
    eq(events.isPublic, true),
    or(isNull(events.seriesId), eq(eventSeries.isPublic, true)),
  );
}

/** The "My events" filter: whose events, and whether cancelled RSVPs count. */
export type MineFilter = { userId: string; includeCancelled: boolean };

/** `?show=mine…` for a signed-in member; null (no filter) otherwise. */
export function mineFromRequest(
  request: Request,
  userId: string | undefined,
): MineFilter | null {
  const show = new URL(request.url).searchParams.get(SHOW_PARAM);
  if (!userId || (show !== "mine" && show !== "mine-cancelled")) return null;
  return { userId, includeCancelled: show === "mine-cancelled" };
}

/**
 * Which events a browse view lists. Normally the publicly listed ones; with
 * "My events" on, whatever the member has a part in instead — including
 * unlisted and cancelled events, which they still need to know about.
 */
export function listedEvent(mine: MineFilter | null) {
  if (!mine) return publiclyListedEvent();
  return or(
    userHasRegistrationCondition(db, mine.userId, mine),
    userHasPendingRequestCondition(db, mine.userId),
  );
}

/** The categories the views can be narrowed to: those with at least one listed event. */
export async function getListedCategories(
  mine: MineFilter | null = null,
  dbOrTx: DbOrTx = db,
): Promise<CategoryOption[]> {
  return listCategoriesOfEvents(dbOrTx, listedEvent(mine));
}

/** The id behind a `?category=` slug; an unknown slug (a stale link) is no filter. */
export async function getCategoryIdBySlug(
  slug: string | null,
  dbOrTx: DbOrTx = db,
): Promise<number | null> {
  if (!slug) return null;
  const category = await findCategoryBySlug(dbOrTx, slug);
  return category?.id ?? null;
}

/**
 * Confirmed-attendee counts and capacities for a batch of listed events,
 * keyed by event id. Each event's category determines its attendee tier — one
 * query for the tiers, then the shared batch helpers for counts and
 * capacities.
 */
export async function getAttendeeStats(
  rows: {
    categoryId: number | null;
    event: { eventId: number; eventSeriesId?: number | null };
  }[],
  dbOrTx: DbOrTx = db,
): Promise<{
  attendeeCounts: Record<number, number>;
  attendeeCapacities: Record<number, number | null>;
}> {
  const attendeeCounts: Record<number, number> = {};
  const attendeeCapacities: Record<number, number | null> = {};
  if (rows.length === 0) return { attendeeCounts, attendeeCapacities };

  const categoryIds = [
    ...new Set(
      rows.map((r) => r.categoryId).filter((id): id is number => id !== null),
    ),
  ];
  const attendeeTiers =
    categoryIds.length > 0
      ? await listTiersBySlug(dbOrTx, ATTENDEE_TIER_SLUG, categoryIds)
      : [];
  const tierByCategory = new Map(
    attendeeTiers.map((t) => [t.categoryId, t.id]),
  );

  const pairs = rows.flatMap((r) => {
    const tierId =
      r.categoryId !== null ? tierByCategory.get(r.categoryId) : undefined;
    if (tierId === undefined) return [];
    return [
      {
        eventId: r.event.eventId,
        seriesId: r.event.eventSeriesId ?? null,
        tierId,
      },
    ];
  });

  const [counts, capacities] = await Promise.all([
    getConfirmedCounts(
      pairs.map((p) => p.eventId),
      [...new Set(pairs.map((p) => p.tierId))],
      dbOrTx,
    ),
    getEffectiveCapacities(pairs, dbOrTx),
  ]);

  for (const p of pairs) {
    const key = capacityKey(p.eventId, p.tierId);
    attendeeCounts[p.eventId] = counts.get(key) ?? 0;
    attendeeCapacities[p.eventId] = capacities.get(key) ?? null;
  }
  return { attendeeCounts, attendeeCapacities };
}

/** One public event as the events calendar needs it. */
export type CalendarEvent = {
  /** Has online joining details. */
  isOnline: boolean;
  eventId: number;
  date: string;
  title: string | null;
  location: unknown;
  startTime: string | null;
  imageUrl: string | null;
  categoryName: string | null;
  categoryColor: string | null;
  /** Only ever true under "My events"; cancelled events aren't listed publicly. */
  cancelled: boolean;
};

export type CalendarMonth = {
  events: CalendarEvent[];
  attendeeCounts: Record<number, number>;
  attendeeCapacities: Record<number, number | null>;
  people: Record<number, CardPeople>;
};

/**
 * Every listed event (see {@link listedEvent}), past or upcoming, on the days
 * one month's calendar shows — including the neighboring months' days that fill
 * out its first and last weeks. Fields are picked explicitly rather than
 * sending the merged event info through, so nothing private (the online join
 * link, #387) can ride along.
 */
export async function getCalendarMonth(
  month: string,
  {
    categoryId = null,
    mine = null,
    viewerId = null,
  }: {
    categoryId?: number | null;
    mine?: MineFilter | null;
    /** Who's looking, which decides the names they may see. */
    viewerId?: string | null;
  } = {},
  dbOrTx: DbOrTx = db,
): Promise<CalendarMonth> {
  if (!CALENDAR_MONTH_PATTERN.test(month)) {
    throw new Error(`Not a calendar month: ${month}`);
  }
  const days = weeksOfMonth(month).flat();

  const rows = (
    await listEventsWithSeriesAndCategory(dbOrTx, {
      where: and(
        gte(eventLocalDateSql, days[0]),
        lte(eventLocalDateSql, days[days.length - 1]),
        listedEvent(mine),
        categoryId ? eq(eventCategoryIdSql, categoryId) : undefined,
      ),
      orderBy: [asc(events.startsAt), asc(events.id)],
    })
  ).map(({ event, eventSeries, categoryId, ...category }) => ({
    categoryId,
    cancelled: event.status === "cancelled",
    info: effectiveEventInfoFromEvent(event, eventSeries),
    ...category,
  }));

  const banners = await getBannerUrls(
    rows.map(({ info }) => ({
      id: info.eventId,
      seriesId: info.eventSeriesId ?? null,
    })),
    "card",
    dbOrTx,
  );

  const listed = rows.map(({ categoryId, info }) => ({
    categoryId,
    event: { eventId: info.eventId, eventSeriesId: info.eventSeriesId },
  }));
  const { attendeeCounts, attendeeCapacities } = await getAttendeeStats(
    listed,
    dbOrTx,
  );
  const people = await getCardPeople(listed, viewerId, dbOrTx);

  return {
    events: rows.map(({ info, cancelled, categoryName, categoryColor }) => ({
      cancelled,
      // Only whether there are join details, never what they are (#387).
      isOnline: onlineDetailsFromEffective(info) != null,
      eventId: info.eventId,
      date: info.date,
      title: info.title ?? null,
      location: info.location ?? null,
      startTime: info.startTime ?? null,
      imageUrl: banners.get(info.eventId) ?? null,
      categoryName,
      categoryColor,
    })),
    attendeeCounts,
    attendeeCapacities,
    people,
  };
}

/** Weakest first, so the strongest wins where someone has several. */
const STANDINGS = [
  "cancelled",
  "pending",
  "waitlisted",
  "awaiting_payment",
  "confirmed",
] as const;

export type ViewerStanding = (typeof STANDINGS)[number];

/**
 * Where `userId` stands for each of `eventIds`: their RSVP or registration,
 * or else a pending application. Events they have no active part in are left
 * out; `includeCancelled` also reports cancelled RSVPs.
 */
export async function getViewerStandings(
  /** Undefined for a signed-out visitor, who stands nowhere. */
  userId: string | undefined,
  eventIds: number[],
  {
    includeCancelled = false,
    dbOrTx = db,
  }: { includeCancelled?: boolean; dbOrTx?: DbOrTx } = {},
): Promise<Record<number, ViewerStanding>> {
  if (!userId || eventIds.length === 0) return {};

  const registered = await listEventStatusesOfUser(dbOrTx, userId, eventIds);
  const applied = await listPendingRequestEventIdsOfUser(
    dbOrTx,
    userId,
    eventIds,
  );

  return Object.fromEntries(
    [
      ...applied.map(({ eventId }) => ({
        eventId,
        status: "pending" as const,
      })),
      ...registered.filter(
        ({ status }) => includeCancelled || status !== "cancelled",
      ),
    ]
      .sort((a, b) => STANDINGS.indexOf(a.status) - STANDINGS.indexOf(b.status))
      .map(({ eventId, status }) => [eventId, status]),
  );
}
