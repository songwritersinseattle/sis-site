import { and, desc, eq } from "drizzle-orm";
import { useLocation } from "react-router";
import { Pagination } from "~/components/events/browse/Pagination";
import { EventCardList } from "~/components/events/EventCardList";
import { readDbContext } from "~/lib/db-context";
import { events } from "~/lib/db/schema";
import { loadEventCards } from "~/lib/events/eventCards.server";
import { alreadyEnded } from "~/lib/events/eventClock";
import { paginate } from "~/lib/events/paginate";
import { listedEvent } from "~/lib/events/publicEvents.server";
import { countEvents } from "~/lib/repositories/events.server";
import { findPublicSeriesBySlug } from "~/lib/repositories/eventSeries.server";
import { Route } from "./+types/past";

const PAGE_SIZE = 12;

export async function loader({ params, context, request }: Route.LoaderArgs) {
  const db = context.get(readDbContext);
  const series = await findPublicSeriesBySlug(db, params.slug);
  if (!series) throw new Response("Not Found", { status: 404 });

  const where = and(
    alreadyEnded(),
    listedEvent(null),
    eq(events.seriesId, series.id),
  );
  const { page, pageCount, offset } = paginate({
    total: await countEvents(db, where),
    pageSize: PAGE_SIZE,
    requestedPage: new URL(request.url).searchParams.get("page"),
  });

  const cards = await loadEventCards(context, {
    where,
    // id tiebreaker keeps pages stable when several events share a start.
    orderBy: [desc(events.startsAt), desc(events.id)],
    limit: PAGE_SIZE,
    offset,
  });

  return { ...cards, page, pageCount };
}

export default function SeriesPastEvents({ loaderData }: Route.ComponentProps) {
  const { page, pageCount, ...cards } = loaderData;
  const { pathname } = useLocation();

  return (
    <div className="space-y-6">
      {cards.rows.length === 0 ? (
        <p className="text-gray-500">No past events to show.</p>
      ) : (
        <EventCardList {...cards} />
      )}
      <Pagination
        page={page}
        pageCount={pageCount}
        hrefFor={(target) =>
          target > 1 ? `${pathname}?page=${target}` : pathname
        }
      />
    </div>
  );
}
