import { Outlet } from "react-router";
import { userContext } from "~/lib/auth-context";
import { BrowseFrame } from "~/components/events/browse/BrowseFrame";
import { loadEventFilters } from "~/lib/events/eventsCalendar.server";
import { TextLink } from "~/components/ui/TextLink";
import { CalendarFeedSubscribe } from "~/components/events/browse/CalendarFeedSubscribe";
import { ShowFilter } from "~/components/events/browse/ShowFilter";
import { SHOW_PARAM } from "~/lib/events/showFilter";
import { Route } from "./+types/browse-layout";

/**
 * The frame shared by the events Calendar, Upcoming and Past views (see
 * BrowseFrame). Each view is a child route with its own loader. Signed-in
 * members can narrow all three to their own events (see ShowFilter).
 */
export async function loader({ request, context }: Route.LoaderArgs) {
  return loadEventFilters(request, context.get(userContext)?.id);
}

export default function EventsBrowseLayout({
  loaderData,
}: Route.ComponentProps) {
  const { isLoggedIn, categories, calendarFeedUrl } = loaderData;

  return (
    <BrowseFrame
      heading="Events"
      basePath="/events"
      defaultView="calendar"
      categories={categories}
      carryParams={[SHOW_PARAM]}
      filters={isLoggedIn && <ShowFilter />}
      actions={
        isLoggedIn && <CalendarFeedSubscribe feedUrl={calendarFeedUrl} />
      }
      footer={
        <p className="text-sm text-gray-500">
          Want to perform?{" "}
          <TextLink to="/showcases">Request a showcase slot</TextLink>.
        </p>
      }
    >
      <Outlet />
    </BrowseFrame>
  );
}
