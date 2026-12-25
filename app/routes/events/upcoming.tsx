import { getBannerUrls } from "~/lib/events/banners.server";
import { and, asc, eq } from "drizzle-orm";
import { notYetEnded } from "~/lib/events/eventClock";
// Note: events only appear here if explicitly materialized (e.g. via admin event detail)
import { readDbContext } from "~/lib/db-context";
import { userContext } from "~/lib/auth-context";
import { events } from "~/lib/db/schema";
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
import type { LocationValue } from "~/lib/events/location";
import { Route } from "./+types/upcoming";
import { effectiveEventInfoFromEvent } from "~/lib/events/effectiveEventInfo";
import {
  omitOnlineDetails,
  onlineDetailsFromEffective,
} from "~/lib/events/onlineDetails";
import { pageMeta } from "~/lib/pageMeta";
import { TextLink } from "~/components/ui/TextLink";
import { listEventsWithSeriesAndCategory } from "~/lib/repositories/events.server";
import { eventCategoryIdSql } from "~/lib/events/eventSql";

export async function loader({ request, context }: Route.LoaderArgs) {
  const db = context.get(readDbContext);
  const mine = mineFromRequest(request, context.get(userContext)?.id);
  const categoryId = await getCategoryIdBySlug(
    categorySlugFromRequest(request),
  );

  // Query upcoming events with series and category info
  const upcomingRows = (
    await listEventsWithSeriesAndCategory(db, {
      where: and(
        notYetEnded(),
        listedEvent(mine),
        categoryId ? eq(eventCategoryIdSql, categoryId) : undefined,
      ),
      orderBy: [asc(events.startsAt), asc(events.id)],
      limit: 20,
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
      upcomingRows.map(({ event }) => ({
        id: event.eventId,
        seriesId: event.eventSeriesId ?? null,
      })),
      "card",
    ),
  );

  const { attendeeCounts, attendeeCapacities } =
    await getAttendeeStats(upcomingRows);
  const people = await getCardPeople(
    upcomingRows,
    context.get(userContext)?.id,
  );
  const standings = await getViewerStandings(
    context.get(userContext)?.id,
    upcomingRows.map(({ event }) => event.eventId),
    { includeCancelled: mine?.includeCancelled },
  );

  return {
    upcomingRows,
    banners,
    attendeeCounts,
    attendeeCapacities,
    standings,
    people,
    mine: mine != null,
  };
}

export function meta(_args: Route.MetaArgs) {
  return pageMeta({ title: "Upcoming Events", path: "/events/upcoming" });
}

export default function UpcomingEventsView({
  loaderData,
}: Route.ComponentProps) {
  const {
    upcomingRows,
    banners,
    attendeeCounts,
    attendeeCapacities,
    standings,
    people,
    mine,
  } = loaderData;

  if (upcomingRows.length === 0) {
    if (mine) {
      return (
        <p className="text-gray-500">
          You haven&rsquo;t RSVP&rsquo;d to any upcoming events —{" "}
          <TextLink to="/events/upcoming">browse events</TextLink>.
        </p>
      );
    }
    return <p className="text-gray-500">No upcoming events at this time.</p>;
  }

  return (
    <div className="space-y-3">
      {upcomingRows.map(
        ({ event, isOnline, cancelled, categoryName, categoryColor }) => (
          <EventCard
            isOnline={isOnline}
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
        ),
      )}
    </div>
  );
}
