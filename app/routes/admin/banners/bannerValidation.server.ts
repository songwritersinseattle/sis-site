import type z from "zod";
import { localToInstant } from "~/lib/events/eventTime";
import type { BannerValues } from "~/lib/banners.server";
import type { bannerFormSchema } from "./bannerForm";

/** Parses a datetime-local value as a Pacific wall-clock time. */
function parseLocalDateTime(value: string | null): Date | null | "invalid" {
  if (!value) return null;
  const [date, time] = value.split("T");
  if (!date || !time) return "invalid";
  try {
    return new Date(localToInstant(date, time).epochMilliseconds);
  } catch {
    return "invalid";
  }
}

/**
 * Shared by the create (index.tsx) and edit (show.tsx) actions — checks that
 * can't be expressed in bannerFormSchema's field-level types alone, and
 * turns the form's strings into the values the DB stores.
 */
export function validateBannerFormValues(
  value: z.infer<typeof bannerFormSchema>,
): { data: BannerValues } | { error: string } {
  if (!value.body.trim()) return { error: "Body is required" };

  const startsAt = parseLocalDateTime(value.startsAt);
  const endsAt = parseLocalDateTime(value.endsAt);
  if (startsAt === "invalid") return { error: "Start time isn't valid" };
  if (endsAt === "invalid") return { error: "End time isn't valid" };
  if (startsAt && endsAt && endsAt <= startsAt) {
    return { error: "End time must be after the start time" };
  }

  if (value.sortOrder !== null && !Number.isInteger(value.sortOrder)) {
    return { error: "Sort order must be a whole number" };
  }

  return {
    data: {
      title: value.title?.trim() || null,
      body: value.body,
      variant: value.variant,
      audience: value.audience,
      dismissible: value.dismissible,
      active: value.active,
      startsAt,
      endsAt,
      sortOrder: value.sortOrder,
    },
  };
}
