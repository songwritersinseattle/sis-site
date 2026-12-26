import { and, desc, eq } from "drizzle-orm";
import { useSearchParams } from "react-router";
import { readDbContext } from "~/lib/db-context";
import { userContext } from "~/lib/auth-context";
import { events } from "~/lib/db/schema";
import { alreadyEnded } from "~/lib/events/eventClock";
import { paginate } from "~/lib/events/paginate";
import { categorySlugFromRequest } from "~/lib/events/categoryFilter";
import {
  getCategoryIdBySlug,
  listedEvent,
  mineFromRequest,
} from "~/lib/events/publicEvents.server";
import { Pagination } from "~/components/events/browse/Pagination";
import { EventCardList } from "~/components/events/EventCardList";
import { loadEventCards } from "~/lib/events/eventCards.server";
import { pageMeta } from "~/lib/pageMeta";
import { Route } from "./+types/past";
import { countEvents } from "~/lib/repositories/events.server";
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

  const { rows: pastRows, ...cards } = await loadEventCards(
    context,
    {
      where,
      // id tiebreaker keeps pages stable when several events share a start.
      orderBy: [desc(events.startsAt), desc(events.id)],
      limit: PAGE_SIZE,
      offset,
    },
    { includeCancelled: mine?.includeCancelled },
  );

  return {
    pastRows,
    ...cards,
    page,
    pageCount,
  };
}

export function meta(_args: Route.MetaArgs) {
  return pageMeta({ title: "Past Events", path: "/events/past" });
}

export default function PastEvents({ loaderData }: Route.ComponentProps) {
  const { pastRows, page, pageCount, ...cards } = loaderData;
  const [searchParams] = useSearchParams();

  return (
    <div className="space-y-6">
      {pastRows.length === 0 ? (
        <p className="text-gray-500">No past events to show.</p>
      ) : (
        <EventCardList rows={pastRows} {...cards} />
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
