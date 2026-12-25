import { getBannerUrls } from "~/lib/events/banners.server";
import { and, desc, eq } from "drizzle-orm";
import { useSearchParams } from "react-router";
import { readDbContext } from "~/lib/db-context";
import { userContext } from "~/lib/auth-context";
import { events } from "~/lib/db/schema";
import { alreadyEnded } from "~/lib/events/eventClock";
import { paginate } from "~/lib/events/paginate";
import { effectiveEventInfoFromEvent } from "~/lib/events/effectiveEventInfo";
import {
  omitOnlineDetails,
  onlineDetailsFromEffective,
} from "~/lib/events/onlineDetails";
import type { LocationValue } from "~/lib/events/location";
import { categorySlugFromRequest } from "~/lib/events/categoryFilter";
import {
  getAttendeeStats,
  getCategoryIdBySlug,
  getViewerStandings,
  listedEvent,
  mineFromRequest,
} from "~/lib/events/publicEvents.server";
import { getCardPeople } from "~/lib/events/cardPeople.server";
import { EventCard } from "~/components/events/EventCard";
import { Pagination } from "~/components/events/browse/Pagination";
import { pageMeta } from "~/lib/pageMeta";
import { Route } from "./+types/past";
import {
  countEvents,
  listEventsWithSeriesAndCategory,
} from "~/lib/repositories/events.server";
import { eventCategoryIdSql } from "~/lib/events/eventSql";

const PAGE_SIZE = 12;

export async function loader({ request, context }: Route.LoaderArgs) {
  const db = context.get(readDbContext);
  const url = new URL(request.url);

  const mine = mineFromRequest(request, context.get(userContext)?.id);
  const categoryId = await getCategoryIdBySlug(
    categorySlugFromRequest(request),
  );

  const where = and(
    alreadyEnded(),
    listedEvent(mine),
    categoryId ? eq(eventCategoryIdSql, categoryId) : undefined,
  );

  const total = await countEvents(db, where);

  const { page, pageCount, offset } = paginate({
    total,
    pageSize: PAGE_SIZE,
    requestedPage: url.searchParams.get("page"),
  });

  const pastRows = (
    await listEventsWithSeriesAndCategory(db, {
      where,
      // id tiebreaker keeps pages stable when several events share a start.
      orderBy: [desc(events.startsAt), desc(events.id)],
      limit: PAGE_SIZE,
      offset,
    })
  ).map(({ event, eventSeries, ...rest }) => {
    const effective = effectiveEventInfoFromEvent(event, eventSeries);
    return {
      // The join link is for confirmed attendees only (#387); these rows are
      // sent to the browser wholesale, so it must not ride along.
      event: omitOnlineDetails(effective),
      // Only whether there are join details, never what they are.
      isOnline: onlineDetailsFromEffective(effective) != null,
      cancelled: event.status === "cancelled",
      ...rest,
    };
  });

  const banners = Object.fromEntries(
    await getBannerUrls(
      pastRows.map(({ event }) => ({
        id: event.eventId,
        seriesId: event.eventSeriesId ?? null,
      })),
      "card",
    ),
  );

  const { attendeeCounts, attendeeCapacities } =
    await getAttendeeStats(pastRows);
  const people = await getCardPeople(pastRows, context.get(userContext)?.id);
  const standings = await getViewerStandings(
    context.get(userContext)?.id,
    pastRows.map(({ event }) => event.eventId),
    { includeCancelled: mine?.includeCancelled },
  );

  return {
    pastRows,
    banners,
    attendeeCounts,
    attendeeCapacities,
    standings,
    people,
    page,
    pageCount,
  };
}

export function meta(_args: Route.MetaArgs) {
  return pageMeta({ title: "Past Events", path: "/events/past" });
}

export default function PastEvents({ loaderData }: Route.ComponentProps) {
  const {
    pastRows,
    banners,
    attendeeCounts,
    attendeeCapacities,
    standings,
    people,
    page,
    pageCount,
  } = loaderData;
  const [searchParams] = useSearchParams();

  return (
    <div className="space-y-6">
      {pastRows.length === 0 ? (
        <p className="text-gray-500">No past events to show.</p>
      ) : (
        <div className="space-y-3">
          {pastRows.map(({ event, cancelled, categoryName, categoryColor }) => (
            <EventCard
              key={event.eventId}
              eventId={event.eventId}
              date={event.date}
              title={event.title ?? "Event"}
              location={event.location as LocationValue}
              startTime={event.startTime}
              attendeeCount={attendeeCounts[event.eventId] ?? 0}
              attendeeCapacity={attendeeCapacities[event.eventId] ?? null}
              categoryName={categoryName}
              categoryColor={categoryColor}
              imageUrl={banners[event.eventId] ?? null}
              standing={standings[event.eventId]}
              eventCancelled={cancelled}
              people={people[event.eventId]}
            />
          ))}
        </div>
      )}

      <Pagination
        page={page}
        pageCount={pageCount}
        hrefFor={(target) => {
          const params = new URLSearchParams(searchParams);
          if (target > 1) params.set("page", String(target));
          else params.delete("page");
          const query = params.toString();
          return query ? `/events/past?${query}` : "/events/past";
        }}
      />
    </div>
  );
}
