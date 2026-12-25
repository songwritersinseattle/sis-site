import { Temporal } from "@js-temporal/polyfill";

// Both ICS files and Google Calendar's URL scheme want an unambiguous UTC
// instant, which is exactly what an event's startsAt/endsAt are.
export function getEventUtcTimeRange(event: { startsAt: Date; endsAt: Date }): {
  start: Temporal.ZonedDateTime;
  end: Temporal.ZonedDateTime;
} {
  return {
    start: Temporal.Instant.fromEpochMilliseconds(
      event.startsAt.getTime(),
    ).toZonedDateTimeISO("UTC"),
    end: Temporal.Instant.fromEpochMilliseconds(
      event.endsAt.getTime(),
    ).toZonedDateTimeISO("UTC"),
  };
}

function toGoogleDateStamp(zonedUtc: Temporal.ZonedDateTime): string {
  return (
    zonedUtc.toPlainDateTime().toString({ smallestUnit: "second" }) + "Z"
  ).replace(/[-:]/g, "");
}

export function buildGoogleCalendarUrl({
  title,
  start,
  end,
  details,
  location,
}: {
  title: string;
  start: Temporal.ZonedDateTime;
  end: Temporal.ZonedDateTime;
  details?: string;
  location?: string;
}): string {
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: title,
    dates: `${toGoogleDateStamp(start)}/${toGoogleDateStamp(end)}`,
  });
  if (details) params.set("details", details);
  if (location) params.set("location", location);

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
