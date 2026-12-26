import { eq } from "drizzle-orm";
import { readDbContext } from "~/lib/db-context";
import { eventSeries } from "~/lib/db/schema";
import { getCategoryFields } from "~/lib/events/categoryFields.server";
import { getSeriesBannerUrls } from "~/lib/events/banners.server";
import { getSeriesHosts } from "~/lib/events/hosts.server";
import { getSeriesAbility } from "~/lib/events/eventAbility.server";
import { Heading2 } from "~/components/ui/Typography";
import { TextLink } from "~/components/ui/TextLink";
import SeriesInfoBox from "~/components/events/SeriesInfoBox";
import { mergeSeriesAndEvent } from "~/lib/events/effectiveEventInfo";
import { resolveUpcomingSeriesDates } from "~/lib/events/upcomingSeriesDates.server";
import { attachAvailability } from "~/lib/events/seriesAvailability.server";
import { getSeriesPerformerCapacity } from "~/lib/events/tierSettings.server";
import { formatEventDate } from "~/lib/dateFormat";
import { SHOWCASE_CATEGORY_SLUG } from "~/lib/events/tierSlugs";
import { omitOnlineDetails } from "~/lib/events/onlineDetails";
import { pageMeta } from "~/lib/pageMeta";
import { Route } from "./+types/detail";
import { findCategoryById } from "~/lib/repositories/eventCategories.server";
import { findPublicSeriesBySlug } from "~/lib/repositories/eventSeries.server";

export async function loader({ params, context }: Route.LoaderArgs) {
  const db = context.get(readDbContext);
  const slug = params.slug;
  if (!slug) throw new Response("Not Found", { status: 404 });

  const series = await findPublicSeriesBySlug(db, slug);
  if (!series) throw new Response("Not Found", { status: 404 });

  const category = series.categoryId
    ? await findCategoryById(db, series.categoryId)
    : null;

  const seriesCategoryFields = await getCategoryFields(series.categoryId);

  const canManage = (await getSeriesAbility(context, series.id)).canOne(
    "manage",
    "EventSeries",
    { id: series.id },
  );

  const isShowcase = category?.slug === SHOWCASE_CATEGORY_SLUG;
  const hosts = await getSeriesHosts(series.id);
  const bannerUrl =
    (await getSeriesBannerUrls([series.id], "large")).get(series.id) ?? null;

  // This page describes the series as a whole, so the series default is the
  // right number here — individual dates below carry their own capacity.
  const performerCapacity = await getSeriesPerformerCapacity(series.id);

  if (!isShowcase) {
    return {
      series: omitOnlineDetails(series),
      bannerUrl,
      category,
      seriesCategoryFields,
      performerCapacity,
      showcaseSeriesData: null,
      canManage,
      hosts,
    };
  }

  const seriesWithDates = await resolveUpcomingSeriesDates(
    eq(eventSeries.id, series.id),
  );
  const [showcaseSeriesData] = await attachAvailability(seriesWithDates);

  return {
    series: omitOnlineDetails(series),
    bannerUrl,
    category,
    seriesCategoryFields,
    performerCapacity,
    showcaseSeriesData: omitOnlineDetails(showcaseSeriesData ?? null),
    canManage,
    hosts,
  };
}

export function meta({ loaderData }: Route.MetaArgs) {
  if (!loaderData) return [{ title: "Not Found" }];
  const { series } = loaderData;
  return pageMeta({ title: series.name, path: `/series/${series.slug}` });
}

export default function SeriesDetail({ loaderData }: Route.ComponentProps) {
  const {
    series,
    bannerUrl,
    seriesCategoryFields,
    performerCapacity,
    showcaseSeriesData,
    canManage,
    hosts,
  } = loaderData;

  return (
    <div className="max-w-2xl space-y-8">
      <SeriesInfoBox
        event={mergeSeriesAndEvent(series)}
        imageUrl={bannerUrl}
        hosts={hosts}
        seriesCategoryFields={seriesCategoryFields}
        performerCapacity={performerCapacity}
        actions={
          canManage ? (
            <TextLink to={`/admin/events/series/${series.id}`}>
              Manage this series
            </TextLink>
          ) : undefined
        }
      />

      {showcaseSeriesData && (
        <div>
          <Heading2 className="mb-3">Upcoming Dates</Heading2>
          {showcaseSeriesData.upcomingDates.length === 0 ? (
            <p className="text-gray-500">No upcoming dates scheduled.</p>
          ) : (
            <>
              <p className="text-gray-600 mb-3">
                Click a date to view details and apply to perform.
              </p>
              <ul className="space-y-1">
                {showcaseSeriesData.upcomingDates.map((d) => (
                  <li key={d.originalDate}>
                    {d.event ? (
                      <TextLink to={`/events/${d.event.id}`}>
                        {formatEventDate(d.date)}
                      </TextLink>
                    ) : (
                      formatEventDate(d.date)
                    )}
                    {d.isFull && (
                      <span className="ml-2 text-sm text-gray-500 font-medium">
                        Roster full
                      </span>
                    )}
                    {!d.isFull && d.isPotentiallyFull && (
                      <span className="ml-2 text-sm text-amber-600 font-medium">
                        Spots may be limited
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </div>
  );
}
