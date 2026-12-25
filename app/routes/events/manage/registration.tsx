import { createServerValidate } from "@tanstack/react-form-remix";
import { formStateFromError } from "~/lib/formErrors";
import { manageEventContext } from "~/lib/events/manageEventContext";
import { reconcileWaitlistAndNotify } from "~/lib/events/rsvpNotifications.server";
import {
  addEventTierField,
  clearEventTierCapacity,
  deleteEventTierField,
  getEventTierFieldSettings,
  getEventTierSettings,
  setEventTierCapacity,
  setEventTierPrice,
  setEventTierRegistrationOpen,
} from "~/lib/events/tierSettings.server";
import {
  TierCapacityPanel,
  tierCapacityFormSchema,
  tierPriceFormSchema,
} from "./components/TierCapacityPanel";
import { EventTierFieldsPanel } from "./components/EventTierFieldsPanel";
import { tierFieldFormOptions } from "~/components/events/TierFieldsList";
import { Route } from "./+types/registration";

export async function loader({ context }: Route.LoaderArgs) {
  const { event, series, effective } = context.get(manageEventContext)!;
  const tierSettings = await getEventTierSettings(
    event.id,
    series?.id ?? null,
    effective.categoryId,
  );
  const tierFieldSettings = await getEventTierFieldSettings(
    event.id,
    effective.categoryId,
  );
  return {
    tierSettings,
    tierFieldSettings,
    hasSeries: event.seriesId !== null,
  };
}

const serverValidateAddEventTierField = createServerValidate({
  ...tierFieldFormOptions,
  onServerValidate: ({ value }) => {
    if (!value.label?.trim()) return "Label is required";
  },
});

export async function action({ request, context }: Route.ActionArgs) {
  const { event, series, effective } = context.get(manageEventContext)!;
  const eventId = event.id;
  const formData = await request.formData();
  const actionType = formData.get("_action") as string;

  // Only tiers belonging to this event's own category may be acted on — the
  // tierId arrives from the client, so a crafted request could otherwise
  // write settings for some unrelated category's tiers.
  async function assertOwnTier(
    tierId: number,
  ): Promise<{ error: string } | null> {
    const tiers = await getEventTierSettings(
      eventId,
      series?.id ?? null,
      effective.categoryId,
    );
    if (!tiers.some((tier) => tier.tierId === tierId)) {
      return { error: "That registration tier isn't part of this event" };
    }
    return null;
  }

  switch (actionType) {
    case "setTierCapacity": {
      const tierId = Number(formData.get("tierId"));
      const tierError = await assertOwnTier(tierId);
      if (tierError) return tierError;

      const parsed = tierCapacityFormSchema.safeParse({
        mode: formData.get("mode"),
        capacity: formData.get("capacity") ?? "",
      });
      if (!parsed.success) return { error: "Invalid capacity settings" };
      const { mode, capacity } = parsed.data;

      if (
        mode === "limited" &&
        (capacity === null || !Number.isInteger(capacity) || capacity < 1)
      ) {
        return { error: "Enter a capacity of 1 or more" };
      }

      const result =
        mode === "inherit"
          ? await clearEventTierCapacity(eventId, tierId)
          : await setEventTierCapacity(
              eventId,
              tierId,
              mode === "unlimited" ? null : capacity,
            );
      // A capacity that went up (or away) may have opened room for people on
      // the waitlist; the cron sweep would catch it within minutes, but the
      // admin who just changed it expects it to happen now.
      await reconcileWaitlistAndNotify(eventId, tierId);
      return result;
    }

    case "setTierRegistrationOpen": {
      const tierId = Number(formData.get("tierId"));
      const tierError = await assertOwnTier(tierId);
      if (tierError) return tierError;

      const registrationOpen = formData.get("registrationOpen") === "true";
      return setEventTierRegistrationOpen(
        eventId,
        tierId,
        registrationOpen,
        series?.id ?? null,
      );
    }

    case "setTierPrice": {
      const tierId = Number(formData.get("tierId"));
      const tierError = await assertOwnTier(tierId);
      if (tierError) return tierError;

      const parsed = tierPriceFormSchema.safeParse({
        mode: formData.get("mode"),
        priceDollars: formData.get("priceDollars") ?? "",
      });
      if (!parsed.success) return { error: "Invalid price settings" };
      const { mode, priceDollars } = parsed.data;

      if (mode === "inherit") {
        return setEventTierPrice(eventId, tierId, null, series?.id ?? null);
      }
      if (priceDollars === null || priceDollars < 0) {
        return { error: "Enter a price of $0 or more" };
      }
      return setEventTierPrice(
        eventId,
        tierId,
        Math.round(priceDollars * 100),
        series?.id ?? null,
      );
    }

    case "addEventTierField": {
      const tierId = Number(formData.get("tierId"));
      const tierError = await assertOwnTier(tierId);
      if (tierError) return tierError;

      let value;
      try {
        value = await serverValidateAddEventTierField(formData);
      } catch (e) {
        return { addFieldFormState: formStateFromError(e) };
      }

      return addEventTierField(eventId, tierId, {
        label: value.label.trim(),
        description: value.description.trim() || null,
        fieldType: value.fieldType,
        role: value.role === "" ? null : value.role,
        required: value.required === "true",
      });
    }

    case "deleteEventTierField": {
      const id = Number(formData.get("id"));
      return deleteEventTierField(id);
    }

    default:
      throw new Response("Bad Request", { status: 400 });
  }
}

export default function RegistrationTab({ loaderData }: Route.ComponentProps) {
  const { tierSettings, tierFieldSettings, hasSeries } = loaderData;

  return (
    <>
      <TierCapacityPanel tiers={tierSettings} hasSeries={hasSeries} />

      <EventTierFieldsPanel tiers={tierFieldSettings} />
    </>
  );
}
