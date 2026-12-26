import { redirect } from "react-router";
import { createServerValidate } from "@tanstack/react-form-remix";
import {
  capacityFieldName,
  priceFieldName,
  SeriesTierDefaultsPanel,
} from "~/components/SeriesAdmin/SeriesTierDefaultsPanel";
import {
  ScheduleSection,
  scheduleFormOptions,
  scheduleFormSchema,
} from "~/components/SeriesAdmin/ScheduleSection";
import {
  SeriesInfoForm,
  seriesInfoFormOptions,
  seriesInfoFormSchema,
} from "~/components/SeriesAdmin/SeriesInfoForm";
import { attachBlob, purgeAttachments } from "~/lib/attachments.server";
import { getSeriesBannerUrls } from "~/lib/events/banners.server";
import { readDbContext } from "~/lib/db-context";
import {
  updateSeriesCustomFields,
  updateSeriesInfo,
  updateSeriesSchedule,
} from "~/lib/events/seriesAdmin.server";
import { getCategoryFields } from "~/lib/events/categoryFields.server";
import { formStateFromError } from "~/lib/formErrors";
import { CustomFieldsSection } from "~/components/SeriesAdmin/CustomFieldsSection";
import {
  getSeriesTierSettings,
  setSeriesTierCapacity,
  setSeriesTierPrice,
} from "~/lib/events/tierSettings.server";
import { userContext } from "~/lib/auth-context";
import { singleImageAction } from "~/lib/singleImageAction.server";
import { assertCanAll, assertCanOne, getAbility } from "~/lib/ability.server";
import {
  addSeriesHost,
  getSeriesHosts,
  removeSeriesHost,
} from "~/lib/events/hosts.server";
import { getSeriesAbility } from "~/lib/events/eventAbility.server";
import {
  addGrantAction,
  getScopedCapabilityGrantsTable,
  parseCapabilities,
  removeGrantAction,
} from "~/lib/events/capabilityGrants.server";
import { CapabilityGrantsTable } from "~/components/CapabilityGrantsTable";
import { HostsPanel } from "~/components/events/HostsPanel";
import { Breadcrumbs } from "~/components/ui/Breadcrumbs";
import { Route } from "./+types/edit";
import { findCategoryById } from "~/lib/repositories/eventCategories.server";
import {
  findOtherSeriesBySlug,
  findSeriesById,
} from "~/lib/repositories/eventSeries.server";

export async function loader({ params, context }: Route.LoaderArgs) {
  const db = context.get(readDbContext);
  const seriesId = Number(params.seriesId);

  const currentUser = context.get(userContext);
  if (!currentUser) {
    return redirect(
      `/login?redirect=${encodeURIComponent(`/admin/events/series/${seriesId}/edit`)}`,
    );
  }

  const series = await findSeriesById(db, seriesId);
  if (!series) throw new Response("Not Found", { status: 404 });

  const ability = await getSeriesAbility(context, seriesId);
  assertCanOne(ability, "manage", "EventSeries", { id: seriesId });

  const seriesCategoryFields = await getCategoryFields(series.categoryId);
  const hosts = await getSeriesHosts(seriesId);
  const seriesTiers = await getSeriesTierSettings(seriesId, series.categoryId);
  const canManageHosts = ability.canAll("manage", "EventSeries");
  const grantRows = canManageHosts
    ? await getScopedCapabilityGrantsTable("series", seriesId)
    : [];
  const category = series.categoryId
    ? await findCategoryById(db, series.categoryId)
    : null;

  return {
    series,
    bannerImage:
      (await getSeriesBannerUrls([seriesId], "card")).get(seriesId) ?? null,
    categoryFields: seriesCategoryFields,
    hosts,
    seriesTiers,
    canManageHosts,
    grantRows,
    hostReviewDefault: category?.hostReviewDefault ?? "allowed",
  };
}

const slugPattern = /^[a-z0-9]+(-[a-z0-9]+)*$/;

const serverValidateSeries = createServerValidate({
  ...seriesInfoFormOptions,
  onServerValidate: ({ value }) => {
    if (!value.name) return "Name is required";
    if (!value.slug?.trim()) return "Slug is required";
    if (!slugPattern.test(value.slug.trim())) {
      return "Slug must contain only lowercase letters, numbers, and hyphens";
    }
  },
});

const serverValidateSchedule = createServerValidate({
  ...scheduleFormOptions,
  onServerValidate: ({ value }) => {
    if (!value.startTime) return "Start time is required";
    if (!value.endTime) return "End time is required";
    if (Number(value.interval) > 1 && !value.anchorDate) {
      return "A starting date is required when scheduling every N weeks/months";
    }
  },
});

export async function action({ request, context, params }: Route.ActionArgs) {
  const db = context.get(readDbContext);
  const seriesId = Number(params.seriesId);
  const currentUser = context.get(userContext);
  assertCanOne(
    await getSeriesAbility(context, seriesId),
    "manage",
    "EventSeries",
    { id: seriesId },
  );

  const formData = await request.formData();
  const actionType = formData.get("_action") as string;

  const bannerResult = await singleImageAction(actionType, formData, {
    setAction: "setBanner",
    removeAction: "removeBanner",
    set: (blobId) =>
      attachBlob({
        recordType: "event_series",
        recordId: seriesId,
        name: "banner",
        blobId,
        actorId: currentUser!.id,
      }),
    remove: () =>
      purgeAttachments("event_series", seriesId, undefined, "banner"),
  });
  if (bannerResult) return bannerResult;

  switch (actionType) {
    case "updateSeries": {
      try {
        const validatedData = await serverValidateSeries(formData);
        const parsedData = seriesInfoFormSchema.parse(validatedData);

        if (parsedData.slug) {
          const conflict = await findOtherSeriesBySlug(
            db,
            parsedData.slug,
            seriesId,
          );
          if (conflict) {
            return {
              formState: {
                errors: [
                  `The slug "${parsedData.slug}" is already used by another series.`,
                ],
                values: {},
                errorMap: {},
              },
            };
          }
        }

        const { isPublic, isActive, ...rest } = parsedData;
        await updateSeriesInfo(seriesId, {
          ...rest,
          isPublic: isPublic === "true",
          isActive: isActive === "true",
        });
      } catch (e) {
        return { formState: formStateFromError(e) };
      }
      return { ok: true };
    }

    case "updateSeriesTierDefaults": {
      const series = await findSeriesById(db, seriesId);
      // Read fields by this series' own tiers rather than trusting any
      // tierId from the submission, so a crafted request can't write
      // defaults for some unrelated category's tiers.
      const tiers = await getSeriesTierSettings(seriesId, series?.categoryId);

      for (const tier of tiers) {
        // A field absent entirely (rather than submitted blank) means this
        // tier wasn't part of the form at all — leave it untouched instead
        // of coercing the missing value into 0/invalid.
        const rawCapacity = formData.get(capacityFieldName(tier.tierId));
        if (rawCapacity !== null) {
          const capacity = rawCapacity === "" ? null : Number(rawCapacity);
          if (
            capacity !== null &&
            (!Number.isInteger(capacity) || capacity < 1)
          ) {
            return {
              error: `Enter a capacity of 1 or more for ${tier.name}`,
            };
          }
          await setSeriesTierCapacity(seriesId, tier.tierId, capacity);
        }

        const rawPrice = formData.get(priceFieldName(tier.tierId));
        if (rawPrice !== null) {
          const priceDollars = rawPrice === "" ? null : Number(rawPrice);
          if (priceDollars !== null && priceDollars < 0) {
            return { error: `Enter a price of $0 or more for ${tier.name}` };
          }
          await setSeriesTierPrice(
            seriesId,
            tier.tierId,
            priceDollars === null ? null : Math.round(priceDollars * 100),
          );
        }
      }

      return { ok: true };
    }

    case "updateSchedule": {
      try {
        const validatedData = await serverValidateSchedule(formData);
        const {
          freq,
          day,
          ordinal,
          interval,
          anchorDate,
          until,
          startTime,
          endTime,
          timeZone,
        } = scheduleFormSchema.parse(validatedData);
        const recurrence = {
          freq,
          day,
          ordinal: Number(ordinal),
          interval: Number(interval),
          anchorDate: anchorDate || undefined,
          until: until || undefined,
        };
        await updateSeriesSchedule(
          seriesId,
          { recurrence, startTime, endTime, timeZone },
          currentUser?.id ?? null,
        );
      } catch (e) {
        return { scheduleFormState: formStateFromError(e) };
      }
      return { ok: true };
    }

    case "updateCustomFields": {
      const series = await findSeriesById(db, seriesId);
      const allFields = await getCategoryFields(series?.categoryId);

      const customFieldValues: Record<string, string | null> = {};
      for (const field of allFields) {
        const raw = formData.get(field.slug);
        customFieldValues[field.slug] =
          typeof raw === "string" && raw.trim() !== "" ? raw.trim() : null;
      }
      await updateSeriesCustomFields(seriesId, customFieldValues);
      return { ok: true };
    }

    // Adding/removing a series host grants (or revokes) management access to
    // every event in the series, not just one — a bigger escalation surface
    // than an individual event host adding another event-only host, so this
    // stays admin-only even though series hosts can reach the rest of this
    // page.
    case "addSeriesHost": {
      assertCanAll(await getAbility(context), "manage", "EventSeries");
      const userId = formData.get("userId") as string | null;
      const target = userId
        ? { userId }
        : { email: formData.get("email") as string };
      return addSeriesHost(seriesId, target);
    }

    case "removeSeriesHost": {
      assertCanAll(await getAbility(context), "manage", "EventSeries");
      const userId = formData.get("userId") as string;
      return removeSeriesHost(seriesId, userId);
    }

    case "addGrant": {
      const userId = formData.get("userId") as string | null;
      const target = userId
        ? { userId }
        : { email: formData.get("email") as string };
      const capabilities = parseCapabilities(formData.get("capability"));
      return addGrantAction(
        "series",
        seriesId,
        target,
        capabilities,
        await getAbility(context),
      );
    }

    case "removeGrant":
      return removeGrantAction(
        Number(formData.get("grantId")),
        await getAbility(context),
      );

    default:
      throw new Response("Bad Request", { status: 400 });
  }
}

export default function EditSeries({ loaderData }: Route.ComponentProps) {
  const {
    series,
    bannerImage,
    categoryFields: seriesCategoryFields,
    hosts,
    seriesTiers,
    canManageHosts,
    grantRows,
    hostReviewDefault,
  } = loaderData;

  return (
    <div className="max-w-[80rem] mx-auto px-4 md:px-8">
      <Breadcrumbs
        className="mb-6"
        items={[
          { label: "Admin", to: "/admin" },
          { label: "Event Series", to: "/admin/events/series" },
          { label: series.name, to: `/admin/events/series/${series.id}` },
          { label: "Edit" },
        ]}
      />
      <SeriesInfoForm series={series} bannerImage={bannerImage} />
      {seriesCategoryFields.length > 0 && (
        <CustomFieldsSection
          fields={seriesCategoryFields}
          values={series.customFields ?? null}
        />
      )}
      {series.categoryId && (
        <SeriesTierDefaultsPanel
          categoryId={series.categoryId}
          tiers={seriesTiers}
        />
      )}
      <ScheduleSection series={series} />
      {canManageHosts && (
        <HostsPanel
          scope="series"
          hosts={hosts}
          className="mb-6"
          intro={
            <p className="text-sm text-gray-600 mb-4">
              Series hosts can manage every event in this series (edit details,
              view RSVPs, cancel events) without being an admin, and are
              automatically added as a host of each new event created in this
              series.
            </p>
          }
        />
      )}
      {canManageHosts && (
        <CapabilityGrantsTable
          title="Permissions"
          description={
            hostReviewDefault === "allowed"
              ? "This series' category lets hosts approve/reject applications by default — grant Review here to let someone do that without being a host. Manage lets someone edit every event in this series and manage its own hosts/grants."
              : "This series' category requires the Review permission to approve/reject applications — hosts can't review unless granted here. Manage lets someone edit every event in this series and manage its own hosts/grants. Grants here apply to every event in this series."
          }
          rows={grantRows}
          addFieldLabel="Add person"
          applicationsPossessive="this series'"
          manageSubject="this series"
        />
      )}
    </div>
  );
}
