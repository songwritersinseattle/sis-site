import { and, asc, eq } from "drizzle-orm";
import { notYetEnded } from "~/lib/events/eventClock";
// Note: events only appear here if explicitly materialized (e.g. via admin event detail)
import { userContext } from "~/lib/auth-context";
import { events } from "~/lib/db/schema";
import { categorySlugFromRequest } from "~/lib/events/categoryFilter";
import {
  getCategoryIdBySlug,
  listedEvent,
  mineFromRequest,
} from "~/lib/events/publicEvents.server";
import { Route } from "./+types/upcoming";
import { EventCardList } from "~/components/events/EventCardList";
import { loadEventCards } from "~/lib/events/eventCards.server";
import { pageMeta } from "~/lib/pageMeta";
import { TextLink } from "~/components/ui/TextLink";
import { eventCategoryIdSql } from "~/lib/events/eventSql";

export async function loader({ request, context }: Route.LoaderArgs) {
  const mine = mineFromRequest(request, context.get(userContext)?.id);
  const categoryId = await getCategoryIdBySlug(
    categorySlugFromRequest(request),
  );

  // Query upcoming events with series and category info
  const { rows: upcomingRows, ...cards } = await loadEventCards(
    context,
    {
      where: and(
        notYetEnded(),
        listedEvent(mine),
        categoryId ? eq(eventCategoryIdSql, categoryId) : undefined,
      ),
      orderBy: [asc(events.startsAt), asc(events.id)],
      limit: 20,
    },
    { includeCancelled: mine?.includeCancelled, showRoster: true },
  );

  return {
    upcomingRows,
    ...cards,
    mine: mine != null,
  };
}

export function meta(_args: Route.MetaArgs) {
  return pageMeta({ title: "Upcoming Events", path: "/events/upcoming" });
}

export default function UpcomingEventsView({
  loaderData,
}: Route.ComponentProps) {
  const { upcomingRows, mine, ...cards } = loaderData;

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

  return <EventCardList rows={upcomingRows} {...cards} />;
}
