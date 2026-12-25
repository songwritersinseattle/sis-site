import { eventLocalSchedule } from "~/lib/events/eventTime";
import { useState } from "react";
import { useFetcher } from "react-router";
import { createServerValidate } from "@tanstack/react-form-remix";
import { formStateFromError } from "~/lib/formErrors";
import { getCategoryFields } from "~/lib/events/categoryFields.server";
import {
  cancelEvent,
  updateEventInfo,
} from "~/lib/events/eventLifecycle.server";
import { attachBlob, purgeAttachments } from "~/lib/attachments.server";
import { getAttachmentUrls } from "~/lib/attachments.server";
import { getSeriesBannerUrls } from "~/lib/events/banners.server";
import { userContext } from "~/lib/auth-context";
import { singleImageAction } from "~/lib/singleImageAction.server";
import { manageEventContext } from "~/lib/events/manageEventContext";
import {
  EventInfoForm,
  eventInfoFormOptions,
  eventInfoFormSchema,
} from "~/components/SeriesAdmin/EventInfoForm";
import type { LocationValue } from "~/lib/events/location";
import { Button } from "~/components/ui/Button";
import { ConfirmDialog } from "~/components/ui/ConfirmDialog";
import { Heading2 } from "~/components/ui/Typography";
import { Route } from "./+types/edit";

export async function loader({ context }: Route.LoaderArgs) {
  const { event, series, effective } = context.get(manageEventContext)!;
  const categoryFields = await getCategoryFields(effective.categoryId);
  const [ownBanners, seriesBanners] = await Promise.all([
    getAttachmentUrls("event", [event.id], "banner", undefined, "card"),
    getSeriesBannerUrls(series ? [series.id] : [], "card"),
  ]);
  const seriesDefaults = series
    ? {
        location: (series.location ?? null) as LocationValue,
        onlineUrl: series.onlineUrl,
        onlineInstructions: series.onlineInstructions,
        imageUrl: seriesBanners.get(series.id) ?? null,
      }
    : null;
  return {
    event,
    effective,
    categoryFields,
    seriesDefaults,
    bannerImage: ownBanners.get(String(event.id)) ?? null,
  };
}

const serverValidate = createServerValidate({
  ...eventInfoFormOptions,
  onServerValidate: ({ value }) => {
    if (!value.startTime) return "Start time is required";
    if (!value.endTime) return "End time is required";
  },
});

export async function action({ request, context }: Route.ActionArgs) {
  const { event } = context.get(manageEventContext)!;
  const eventId = event.id;
  const formData = await request.formData();
  const actionType = formData.get("_action") as string;

  const actorId = context.get(userContext)!.id;
  const bannerResult = await singleImageAction(actionType, formData, {
    setAction: "setBanner",
    removeAction: "removeBanner",
    set: (blobId) =>
      attachBlob({
        recordType: "event",
        recordId: eventId,
        name: "banner",
        blobId,
        actorId,
      }),
    remove: () => purgeAttachments("event", eventId, undefined, "banner"),
  });
  if (bannerResult) return bannerResult;

  switch (actionType) {
    case "updateEvent": {
      try {
        const validatedData = await serverValidate(formData);
        const { commentsEnabled, ...rest } =
          eventInfoFormSchema.parse(validatedData);
        await updateEventInfo(eventId, {
          ...rest,
          commentsEnabled: commentsEnabled === "true",
        });
      } catch (e) {
        return { formState: formStateFromError(e) };
      }
      return { ok: true };
    }

    case "cancelEvent": {
      await cancelEvent(eventId);
      return { ok: true };
    }

    default:
      throw new Response("Bad Request", { status: 400 });
  }
}

export default function EditTab({ loaderData }: Route.ComponentProps) {
  const { event, categoryFields, seriesDefaults, bannerImage } = loaderData;
  const schedule = eventLocalSchedule(event);

  return (
    <>
      <EventInfoForm
        heading="Event details"
        submitLabel="Save"
        actionName="updateEvent"
        bannerImage={bannerImage}
        categoryFields={categoryFields}
        seriesDefaults={seriesDefaults}
        defaultValues={{
          title: event.title ?? "",
          description: event.description ?? "",
          location: (event.location ?? null) as LocationValue,
          startTime: schedule.startTime,
          endTime: schedule.endTime,
          timeZone: event.timeZone,
          customFields: event.customFields ?? {},
          onlineUrl: event.onlineUrl ?? null,
          onlineInstructions: event.onlineInstructions ?? null,
          commentsEnabled: event.commentsEnabled ? "true" : "false",
        }}
      />

      <CancelEventSection status={event.status} />
    </>
  );
}

function CancelEventSection({ status }: { status: string }) {
  const fetcher = useFetcher<{ ok: boolean }>();
  const [confirming, setConfirming] = useState(false);

  if (status === "cancelled") {
    return (
      <section>
        <Heading2 className="mb-4">Cancel event</Heading2>
        <p className="text-gray-600">This event has already been cancelled.</p>
      </section>
    );
  }

  return (
    <section>
      <Heading2 className="mb-4">Cancel event</Heading2>
      <Button
        type="button"
        className="bg-red-600 hover:bg-red-800"
        disabled={fetcher.state !== "idle"}
        onClick={() => setConfirming(true)}
      >
        Cancel this event
      </Button>
      <ConfirmDialog
        open={confirming}
        onOpenChange={(open) => !open && setConfirming(false)}
        title="Cancel this event?"
        description="Attendees will still be able to see this event, marked as cancelled. This cannot be undone from here."
        confirmLabel="Cancel event"
        destructive
        onConfirm={async () => {
          await fetcher.submit({ _action: "cancelEvent" }, { method: "post" });
        }}
      />
    </section>
  );
}
