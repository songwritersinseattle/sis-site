import { createEvents, type EventAttributes } from "ics";
import { getUserIdForCalendarFeedToken } from "~/lib/events/calendarFeedToken.server";
import { getUserCalendarEvents } from "~/lib/events/rsvp.server";
import { getEventUtcTimeRange } from "~/lib/events/addToCalendar";
import type { LocationValue } from "~/lib/events/location";
import { Route } from "./+types/calendar-feed";

export async function loader({ request, params }: Route.LoaderArgs) {
  const userId = await getUserIdForCalendarFeedToken(params.token);
  if (!userId) throw new Response("Not Found", { status: 404 });

  const origin = new URL(request.url).origin;
  const registrations = await getUserCalendarEvents(userId);

  const icsEvents: EventAttributes[] = registrations.map((registration) => {
    const location = registration.location as LocationValue;
    const online = registration.onlineDetails;
    const icsLocation = location?.properties?.name ?? online?.url ?? undefined;
    const { start, end } = getEventUtcTimeRange(registration);

    return {
      uid: `songwritersinseattle-registration-${registration.registrationId}@songwritersinseattle.com`,
      title: registration.title,
      start: [start.year, start.month, start.day, start.hour, start.minute],
      end: [end.year, end.month, end.day, end.hour, end.minute],
      startInputType: "utc",
      startOutputType: "utc",
      endInputType: "utc",
      endOutputType: "utc",
      ...(icsLocation ? { location: icsLocation } : {}),
      ...(online?.instructions ? { description: online.instructions } : {}),
      url: online?.url ?? `${origin}/events/${registration.eventId}`,
    };
  });

  const { error, value } = createEvents(icsEvents, {
    productId: "songwritersinseattle.com/ics",
    calName: "Songwriters in Seattle – My Events",
  });

  if (error || !value) {
    throw new Response("Could not generate calendar file", { status: 500 });
  }

  return new Response(value, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'attachment; filename="my-events.ics"',
    },
  });
}
