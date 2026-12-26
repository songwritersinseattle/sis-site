import { and, asc, eq } from "drizzle-orm";
import { EventCardList } from "~/components/events/EventCardList";
import { readDbContext } from "~/lib/db-context";
import { events } from "~/lib/db/schema";
import { loadEventCards } from "~/lib/events/eventCards.server";
import { notYetEnded } from "~/lib/events/eventClock";
import { listedEvent } from "~/lib/events/publicEvents.server";
import { findPublicSeriesBySlug } from "~/lib/repositories/eventSeries.server";
import { Route } from "./+types/upcoming";

export async function loader({ params, context }: Route.LoaderArgs) {
  const series = await findPublicSeriesBySlug(
    context.get(readDbContext),
    params.slug,
  );
  if (!series) throw new Response("Not Found", { status: 404 });

  return loadEventCards(
    context,
    {
      where: and(
        notYetEnded(),
        listedEvent(null),
        eq(events.seriesId, series.id),
      ),
      orderBy: [asc(events.startsAt), asc(events.id)],
      limit: 20,
    },
    { showRoster: true },
  );
}

export default function SeriesUpcomingEvents({
  loaderData,
}: Route.ComponentProps) {
  if (loaderData.rows.length === 0) {
    return <p className="text-gray-500">No upcoming events at this time.</p>;
  }
  return <EventCardList {...loaderData} />;
}
