import type { RouterContextProvider } from "react-router";
import { readDbContext } from "~/lib/db-context";
import { userContext } from "~/lib/auth-context";
import { getBannerUrls } from "~/lib/events/banners.server";
import { getCardPeople } from "~/lib/events/cardPeople.server";
import { getRosterStatuses } from "~/lib/events/seriesAvailability.server";
import { effectiveEventInfoFromEvent } from "~/lib/events/effectiveEventInfo";
import {
  omitOnlineDetails,
  onlineDetailsFromEffective,
} from "~/lib/events/onlineDetails";
import {
  getAttendeeStats,
  getViewerStandings,
} from "~/lib/events/publicEvents.server";
import { listEventsWithSeriesAndCategory } from "~/lib/repositories/events.server";

type ListOptions = Parameters<typeof listEventsWithSeriesAndCategory>[1];

/** Everything an EventCardList needs for the events the query picks out. */
export async function loadEventCards(
  context: Readonly<RouterContextProvider>,
  query: ListOptions,
  {
    includeCancelled,
    showRoster,
  }: {
    includeCancelled?: boolean;
    /** For events still to come, where there may be a slot to ask for. */
    showRoster?: boolean;
  } = {},
) {
  const userId = context.get(userContext)?.id;
  const rows = (
    await listEventsWithSeriesAndCategory(context.get(readDbContext), query)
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
      rows.map(({ event }) => ({
        id: event.eventId,
        seriesId: event.eventSeriesId ?? null,
      })),
      "card",
    ),
  );

  const { attendeeCounts, attendeeCapacities } = await getAttendeeStats(rows);
  const people = await getCardPeople(rows, userId);
  const standings = await getViewerStandings(
    userId,
    rows.map(({ event }) => event.eventId),
    { includeCancelled },
  );

  const rosterStatuses = showRoster
    ? await getRosterStatuses(
        rows.flatMap(({ event, cancelled }) =>
          !cancelled && event.eventSeriesId != null
            ? [{ eventId: event.eventId, seriesId: event.eventSeriesId }]
            : [],
        ),
      )
    : {};

  return {
    rosterStatuses,
    rows,
    banners,
    attendeeCounts,
    attendeeCapacities,
    standings,
    people,
  };
}
