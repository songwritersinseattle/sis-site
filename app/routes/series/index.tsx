import { getSeriesBannerUrls } from "~/lib/events/banners.server";
import { instantToLocal } from "~/lib/events/eventTime";
import { readDbContext } from "~/lib/db-context";
import { CardShell } from "~/components/CardShell";
import {
  EVENT_CARD_DATE_LINE_CLASSNAME,
  EVENT_CARD_TITLE_CLASSNAME,
} from "~/components/events/eventCardStyles";
import { formatEventDate } from "~/lib/dateFormat";
import { pageMeta } from "~/lib/pageMeta";
import { Route } from "./+types/index";
import { listActivePublicSeriesWithCategoryName } from "~/lib/repositories/eventSeries.server";
import { listNextEventStarts } from "~/lib/repositories/events.server";

export async function loader({ context }: Route.LoaderArgs) {
  const db = context.get(readDbContext);
  const seriesRows = await listActivePublicSeriesWithCategoryName(db);

  // "Next" is the next event actually scheduled in the database — not the
  // next date the series' rrule projects, which may never have been created
  // as an event. Cancelled and not-yet-public events don't count.
  const nextEventDates = seriesRows.length
    ? await listNextEventStarts(
        db,
        seriesRows.map((series) => series.id),
      )
    : [];
  const nextDateBySeriesId = new Map(
    nextEventDates.map((row) => [row.seriesId, row.nextStartsAt]),
  );

  const bannerBySeriesId = await getSeriesBannerUrls(
    seriesRows.map((series) => series.id),
    "card",
  );

  const seriesList = seriesRows
    // A series with no slug has no public /series/:slug page to link to.
    .filter((series) => series.slug !== null)
    .map((series) => ({
      id: series.id,
      slug: series.slug as string,
      name: series.name,
      categoryName: series.category?.name ?? null,
      nextDate: nextLocalDate(
        nextDateBySeriesId.get(series.id),
        series.timeZone,
      ),
      imageUrl: bannerBySeriesId.get(series.id) ?? null,
    }));

  return { seriesList };
}

function nextLocalDate(startsAt: Date | null | undefined, timeZone: string) {
  return startsAt ? instantToLocal(startsAt, timeZone).date : null;
}

export function meta(_args: Route.MetaArgs) {
  return pageMeta({ title: "Event Series", path: "/series" });
}

export default function SeriesIndex({ loaderData }: Route.ComponentProps) {
  const { seriesList } = loaderData;

  return (
    <div className="space-y-6">
      <h1 className="font-serif text-3xl font-bold">Event Series</h1>

      {seriesList.length === 0 ? (
        <p className="text-gray-500">No active event series at this time.</p>
      ) : (
        <div className="space-y-3">
          {seriesList.map((series) => (
            <CardShell
              key={series.id}
              href={`/series/${series.slug}`}
              imageUrl={series.imageUrl}
            >
              <h2 className={EVENT_CARD_TITLE_CLASSNAME}>{series.name}</h2>
              {series.nextDate && (
                <p className={EVENT_CARD_DATE_LINE_CLASSNAME}>
                  Next: {formatEventDate(series.nextDate)}
                </p>
              )}
              {series.categoryName && (
                <p className="text-sm text-gray-500 mt-1">
                  {series.categoryName}
                </p>
              )}
            </CardShell>
          ))}
        </div>
      )}
    </div>
  );
}
