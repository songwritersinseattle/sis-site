import { DEFAULT_EVENT_TIME_ZONE, todayInZone } from "~/lib/dateFormat";
import { monthFromRequest, monthOfDate } from "~/lib/events/calendarMonth";
import { getCalendarFeedToken } from "~/lib/events/calendarFeedToken.server";
import { categorySlugFromRequest } from "~/lib/events/categoryFilter";
import {
  getCalendarMonth,
  getCategoryIdBySlug,
  getListedCategories,
  getViewerStandings,
  mineFromRequest,
} from "~/lib/events/publicEvents.server";

/** What the filter row above the events views needs. */
export async function loadEventFilters(
  request: Request,
  userId: string | undefined,
) {
  const calendarFeedToken = userId ? await getCalendarFeedToken(userId) : null;

  return {
    isLoggedIn: userId != null,
    categories: await getListedCategories(mineFromRequest(request, userId)),
    calendarFeedUrl: calendarFeedToken
      ? `${new URL(request.url).origin}/my-events/${calendarFeedToken}/calendar.ics`
      : null,
  };
}

/**
 * One month of the events calendar. `?month=YYYY-MM` is the month shown (this
 * month by default), so paging back into the past is just a different URL —
 * shareable, and the back button works.
 */
export async function loadEventsCalendar(
  request: Request,
  userId: string | undefined,
) {
  const today = todayInZone(DEFAULT_EVENT_TIME_ZONE);
  const month = monthFromRequest(request, monthOfDate(today));
  const categoryId = await getCategoryIdBySlug(
    categorySlugFromRequest(request),
  );
  const mine = mineFromRequest(request, userId);
  const calendarMonth = await getCalendarMonth(month, {
    categoryId,
    mine,
    viewerId: userId,
  });

  return {
    month,
    today,
    ...calendarMonth,
    standings: await getViewerStandings(
      userId,
      calendarMonth.events.map((event) => event.eventId),
      { includeCancelled: mine?.includeCancelled },
    ),
  };
}
