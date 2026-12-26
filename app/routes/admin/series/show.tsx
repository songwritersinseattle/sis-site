import { redirect } from "react-router";
import { readDbContext } from "~/lib/db-context";
import {
  cancelEvent,
  createSeriesEvent,
  rescheduleSeriesEvent,
  uncancelEvent,
} from "~/lib/events/eventLifecycle.server";
import { getCategoryFields } from "~/lib/events/categoryFields.server";
import {
  capacityKey,
  getConfirmedCounts,
  getEffectiveCapacities,
} from "~/lib/events/capacity.server";
import { UpcomingEventsSection } from "~/components/SeriesAdmin/UpcomingEventsSection";
import { RequestsTable } from "~/components/SeriesAdmin/RequestsTable";
import {
  approveRequestAction,
  rejectRequestAction,
  reassignRequestAction,
} from "~/lib/events/registrationRequestActions.server";
import {
  getApprovalTiersForCategory,
  getEventTierFieldsForPairs,
  getPerformerTierForSeries,
} from "~/lib/events/tiers.server";
import {
  addSeriesTierField,
  deleteSeriesTierField,
  getSeriesPerformerCapacity,
  getSeriesTierFieldSettings,
} from "~/lib/events/tierSettings.server";
import { toRequestDisplay } from "~/lib/events/display";
import { attachPastPerformances } from "~/lib/events/applicantHistory.server";
import { attachApplicantProfiles } from "~/lib/events/applicantProfile.server";
import { userContext } from "~/lib/auth-context";
import {
  getEventAbility,
  getSeriesAbility,
} from "~/lib/events/eventAbility.server";
import { assertCanOne } from "~/lib/ability.server";
import { Route } from "./+types/show";
import SeriesInfoBox from "~/components/events/SeriesInfoBox";
import { AdminFooter } from "~/components/events/AdminFooter";
import EventCategoryBadge from "~/components/events/EventCategoryBadge";
import { mergeSeriesAndEvent } from "~/lib/events/effectiveEventInfo";
import {
  hasScheduleTimes,
  resolveEventByOriginalDate,
  seriesEventDefaultsForInsert,
} from "~/lib/events/resolveEventByDate.server";
import { seriesRRule } from "~/lib/events/schedule";
import { getSeriesBannerUrls } from "~/lib/events/banners.server";
import { getSeriesHosts } from "~/lib/events/hosts.server";
import { formStateFromError } from "~/lib/formErrors";
import { createServerValidate } from "@tanstack/react-form-remix";
import { SeriesTierFieldsPanel } from "./components/SeriesTierFieldsPanel";
import { tierFieldFormOptions } from "~/components/events/TierFieldsList";
import { Breadcrumbs } from "~/components/ui/Breadcrumbs";
import { findCategoryById } from "~/lib/repositories/eventCategories.server";
import { listRequestsForEvents } from "~/lib/repositories/registrationRequests.server";
import { findSeriesById } from "~/lib/repositories/eventSeries.server";
import {
  findSeriesEvent,
  listEventsOfSeries,
} from "~/lib/repositories/events.server";

export async function loader({ params, context }: Route.LoaderArgs) {
  const db = context.get(readDbContext);
  const seriesId = Number(params.seriesId);
  if (isNaN(seriesId)) throw new Response("Not Found", { status: 404 });

  const currentUser = context.get(userContext);
  if (!currentUser) {
    return redirect(
      `/login?redirect=${encodeURIComponent(`/admin/events/series/${seriesId}`)}`,
    );
  }

  const series = await findSeriesById(db, seriesId);
  if (!series) throw new Response("Not Found", { status: 404 });

  assertCanOne(
    await getSeriesAbility(context, seriesId),
    "manage",
    "EventSeries",
    { id: seriesId },
  );

  const category = series.categoryId
    ? ((await findCategoryById(db, series.categoryId)) ?? null)
    : null;

  const seriesCategoryFields = await getCategoryFields(series.categoryId);

  const performerTier = await getPerformerTierForSeries(seriesId);
  // Every approval-required tier of this series' category, not just the
  // one slugged "performer" (#171) — so a second approval tier's
  // applications show up here for a host to review at all.
  const approvalTiers = await getApprovalTiersForCategory(series.categoryId);
  const approvalTierIds = approvalTiers.map((tier) => tier.id);
  const tierNameById = new Map(approvalTiers.map((t) => [t.id, t.name]));

  const seriesEvents = await listEventsOfSeries(db, seriesId);

  const eventIds = seriesEvents.map((e) => e.id);
  const rawRequests =
    eventIds.length > 0 && approvalTierIds.length > 0
      ? await listRequestsForEvents(db, eventIds, approvalTierIds)
      : [];

  const fieldsByPair = await getEventTierFieldsForPairs(
    rawRequests.map((r) => ({ eventId: r.eventId, tierId: r.tierId })),
  );
  const requests = await attachApplicantProfiles(
    await attachPastPerformances(
      rawRequests.map((r) =>
        toRequestDisplay(
          r,
          fieldsByPair.get(capacityKey(r.eventId, r.tierId)) ?? [],
          undefined,
          approvalTiers.length > 1 ? tierNameById.get(r.tierId) : undefined,
        ),
      ),
    ),
  );

  // Review rights are granted per event, not per series, and this table
  // spans every event in the series — a viewer who can manage the series
  // (the gate above) isn't necessarily allowed to review every event's
  // applications (#181/#269's granular grants), so check once per distinct
  // event rather than assuming a single series-wide answer.
  const requestEventIds = [...new Set(rawRequests.map((r) => r.eventId))];
  const canReviewByEventId = Object.fromEntries(
    await Promise.all(
      requestEventIds.map(
        async (id) =>
          [
            id,
            (await getEventAbility(context, id)).canOne(
              "review",
              "RegistrationRequest",
              { eventId: id },
            ),
          ] as const,
      ),
    ),
  );

  const rosterCounts: Record<string, number> = {};
  const effectiveMaxByDate: Record<string, number | null> = {};

  if (eventIds.length > 0 && performerTier) {
    const [counts, capacities] = await Promise.all([
      getConfirmedCounts(eventIds, [performerTier.id]),
      getEffectiveCapacities(
        seriesEvents.map((event) => ({
          eventId: event.id,
          seriesId,
          tierId: performerTier.id,
        })),
      ),
    ]);

    for (const event of seriesEvents) {
      const key = capacityKey(event.id, performerTier.id);
      rosterCounts[event.originalDate] = counts.get(key) ?? 0;
      effectiveMaxByDate[event.originalDate] = capacities.get(key) ?? null;
    }
  }

  const hosts = await getSeriesHosts(seriesId);
  const bannerUrl =
    (await getSeriesBannerUrls([seriesId], "large")).get(seriesId) ?? null;

  const performerCapacity = await getSeriesPerformerCapacity(seriesId);

  const tierFieldSettings = await getSeriesTierFieldSettings(
    seriesId,
    series.categoryId,
  );

  return {
    series,
    bannerUrl,
    category,
    seriesCategoryFields,
    requests,
    canReviewByEventId,
    events: seriesEvents,
    rosterCounts,
    effectiveMaxByDate,
    performerCapacity,
    hosts,
    tierFieldSettings,
  };
}

const serverValidateAddSeriesTierField = createServerValidate({
  ...tierFieldFormOptions,
  onServerValidate: ({ value }) => {
    if (!value.label?.trim()) return "Label is required";
  },
});

export async function action({ request, context, params }: Route.ActionArgs) {
  const db = context.get(readDbContext);
  const seriesId = Number(params.seriesId);
  if (isNaN(seriesId)) throw new Response("Not Found", { status: 404 });

  const currentUser = context.get(userContext);
  assertCanOne(
    await getSeriesAbility(context, seriesId),
    "manage",
    "EventSeries",
    { id: seriesId },
  );

  const formData = await request.formData();
  const actionType = formData.get("_action") as string;

  async function getSeriesOrThrow() {
    const series = await findSeriesById(db, seriesId);
    if (!series) throw new Response("Series not found", { status: 404 });
    return series;
  }

  switch (actionType) {
    // Materializes an occurrence (or a one-off date) as a hidden draft event
    // seeded from the series' defaults, then lands on its manage page to
    // fill in the details. Arbitrary dates are allowed on purpose — one-off
    // events needn't match the series' rrule.
    case "createEvent": {
      const originalDate = formData.get("originalDate") as string;
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(originalDate) ||
        Number.isNaN(Date.parse(originalDate))
      ) {
        throw new Response(`${originalDate} is not a valid date.`, {
          status: 404,
        });
      }
      const series = await getSeriesOrThrow();
      if (!hasScheduleTimes(series)) {
        throw new Response(
          "Set the series' start and end time before creating an event.",
          { status: 400 },
        );
      }

      const existing = await findSeriesEvent(db, seriesId, originalDate);
      if (existing) return redirect(`/events/${existing.id}/manage`);

      const event = await createSeriesEvent(seriesId, originalDate, {
        ...seriesEventDefaultsForInsert(series),
        title: series.name,
        // A new event starts as a draft until it's published from its
        // manage page, even when the series itself is live.
        isPublic: false,
      });
      return redirect(`/events/${event.id}/manage`);
    }
    case "cancelEvent": {
      const originalDate = formData.get("originalDate") as string;
      const series = await getSeriesOrThrow();
      const { event } = await resolveEventByOriginalDate(series, originalDate);
      await cancelEvent(event.id, { date: originalDate });

      return { ok: true };
    }
    case "rescheduleEvent": {
      const originalDate = formData.get("originalDate") as string;
      const newDate = formData.get("newDate") as string;
      const series = await getSeriesOrThrow();
      await rescheduleSeriesEvent(series, originalDate, newDate);
      return { ok: true };
    }
    case "uncancelEvent": {
      const originalDate = formData.get("originalDate") as string;
      const series = await getSeriesOrThrow();
      const { event } = await resolveEventByOriginalDate(series, originalDate);
      await uncancelEvent(event.id);
      return { ok: true };
    }
    // Checked against the request's own event, not the series-wide
    // manage-series check above — managing the series doesn't imply
    // review rights on every one of its events (#181/#269).
    case "approveRequest":
      return approveRequestAction(
        Number(formData.get("requestId")),
        currentUser,
      );
    case "rejectRequest":
      return rejectRequestAction(
        Number(formData.get("requestId")),
        currentUser,
      );
    case "reassignRequest":
      return reassignRequestAction(
        Number(formData.get("requestId")),
        Number(formData.get("targetEventId")),
        currentUser,
      );
    case "addSeriesTierField": {
      const series = await getSeriesOrThrow();

      // tierId arrives from the client and must belong to this series' own
      // category — same re-validation shape as events/manage.tsx's tier
      // settings actions.
      const tierId = Number(formData.get("tierId"));
      const tiers = await getSeriesTierFieldSettings(
        seriesId,
        series.categoryId,
      );
      if (!tiers.some((tier) => tier.tierId === tierId)) {
        return { error: "That registration tier isn't part of this series" };
      }

      let value;
      try {
        value = await serverValidateAddSeriesTierField(formData);
      } catch (e) {
        return { addFieldFormState: formStateFromError(e) };
      }

      return addSeriesTierField(seriesId, tierId, {
        label: value.label.trim(),
        description: value.description.trim() || null,
        fieldType: value.fieldType,
        role: value.role === "" ? null : value.role,
        required: value.required === "true",
      });
    }
    case "deleteSeriesTierField": {
      const id = Number(formData.get("id"));
      return deleteSeriesTierField(id);
    }
    default:
      throw new Response("Bad Request", { status: 400 });
  }
}

export default function AdminSeriesDetail({
  loaderData,
}: Route.ComponentProps) {
  const {
    series,
    bannerUrl,
    category,
    seriesCategoryFields,
    requests,
    canReviewByEventId,
    events,
    rosterCounts,
    effectiveMaxByDate,
    performerCapacity,
    hosts,
    tierFieldSettings,
  } = loaderData;

  return (
    <div className="max-w-[80rem] mx-auto px-4 md:px-8 space-y-8">
      <Breadcrumbs
        items={[
          { label: "Admin", to: "/admin" },
          { label: "Event Series", to: "/admin/events/series" },
          { label: series.name },
        ]}
      />

      <SeriesInfoBox
        event={mergeSeriesAndEvent(series)}
        imageUrl={bannerUrl}
        hosts={hosts}
        seriesCategoryFields={seriesCategoryFields}
        performerCapacity={performerCapacity}
        footer={
          <AdminFooter
            links={[
              ...(series.slug && series.isPublic
                ? [
                    {
                      to: `/series/${series.slug}`,
                      label: "View public page",
                      newTab: true,
                    },
                  ]
                : []),
              { to: `/admin/events/series/${series.id}/edit`, label: "Edit" },
            ]}
          />
        }
        actions={
          <div className="flex flex-col gap-1 items-end">
            {category && (
              <EventCategoryBadge
                categoryName={category.name}
                categoryColor={category.color}
              />
            )}
            {!series.isPublic && (
              <span className="text-xs text-gray-500 font-medium">Private</span>
            )}
          </div>
        }
      />

      <UpcomingEventsSection
        series={{ rrule: seriesRRule(series), timeZone: series.timeZone }}
        events={events}
        rosterCounts={rosterCounts}
        effectiveMaxByDate={effectiveMaxByDate}
      />

      <SeriesTierFieldsPanel tiers={tierFieldSettings} />

      <RequestsTable
        requests={requests}
        canReview={(req) => canReviewByEventId[req.eventId] ?? false}
      />
    </div>
  );
}
