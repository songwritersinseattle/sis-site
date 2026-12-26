import { Outlet } from "react-router";
import { BrowseTabs } from "~/components/events/browse/BrowseTabs";
import { readDbContext } from "~/lib/db-context";
import { getCategoryFields } from "~/lib/events/categoryFields.server";
import { getSeriesBannerUrls } from "~/lib/events/banners.server";
import { getSeriesHosts } from "~/lib/events/hosts.server";
import { getSeriesAbility } from "~/lib/events/eventAbility.server";
import SeriesInfoBox from "~/components/events/SeriesInfoBox";
import { AdminFooter } from "~/components/events/AdminFooter";
import { mergeSeriesAndEvent } from "~/lib/events/effectiveEventInfo";
import { getSeriesPerformerCapacity } from "~/lib/events/tierSettings.server";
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

  const hosts = await getSeriesHosts(series.id);
  const bannerUrl =
    (await getSeriesBannerUrls([series.id], "large")).get(series.id) ?? null;

  // This page describes the series as a whole, so the series default is the
  // right number here — individual dates below carry their own capacity.
  const performerCapacity = await getSeriesPerformerCapacity(series.id);

  return {
    series: omitOnlineDetails(series),
    bannerUrl,
    category,
    seriesCategoryFields,
    performerCapacity,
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
        footer={
          canManage && (
            <AdminFooter
              links={[
                { to: `/admin/events/series/${series.id}`, label: "Manage" },
                { to: `/admin/events/series/${series.id}/edit`, label: "Edit" },
              ]}
            />
          )
        }
      />

      <div className="space-y-4">
        <BrowseTabs
          basePath={`/series/${series.slug}`}
          only={["upcoming", "past"]}
          preventScrollReset
        />
        <Outlet />
      </div>
    </div>
  );
}
