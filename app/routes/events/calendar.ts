import { createEvent } from "ics";
import { loadEvent } from "~/lib/events/loadEvent.server";
import { getEventUtcTimeRange } from "~/lib/events/addToCalendar";
import type { LocationValue } from "~/lib/events/location";
import { onlineDetailsFromEffective } from "~/lib/events/onlineDetails";
import { getEventAbility } from "~/lib/events/eventAbility.server";
import { Route } from "./+types/calendar";

export async function loader({ params, context }: Route.LoaderArgs) {
  const eventId = Number(params.eventId);
  if (isNaN(eventId)) throw new Response("Not Found", { status: 404 });

  const result = await loadEvent(eventId);
  if (!result) throw new Response("Not Found", { status: 404 });
  const { event, effective } = result;

  // Same gate as events/detail.tsx — a hidden event's .ics download
  // shouldn't be reachable by direct link either.
  const ability = await getEventAbility(context, event.id);
  const canManage = ability.canOne("manage", "Event", { id: event.id });
  if (!event.isPublic && !canManage) {
    throw new Response("Not Found", { status: 404 });
  }

  const title = effective.title ?? "Event";
  const location = effective.location as LocationValue;
  // The join link is only for confirmed attendees and hosts (#387), same as
  // on the event page — this download is otherwise public.
  const onlineDetails = onlineDetailsFromEffective(effective);
  const joinDetails =
    onlineDetails &&
    ability.canOne("read", "OnlineDetails", { eventId: event.id })
      ? onlineDetails
      : null;
  const icsLocation =
    location?.properties?.name ?? joinDetails?.url ?? undefined;
  const eventPageUrl = `https://www.songwritersinseattle.com/events/${event.id}`;
  const { start, end } = getEventUtcTimeRange(event);

  const { error, value } = createEvent({
    uid: `songwritersinseattle-event-${event.id}@songwritersinseattle.com`,
    title,
    start: [start.year, start.month, start.day, start.hour, start.minute],
    end: [end.year, end.month, end.day, end.hour, end.minute],
    startInputType: "utc",
    startOutputType: "utc",
    endInputType: "utc",
    endOutputType: "utc",
    ...(icsLocation ? { location: icsLocation } : {}),
    ...(joinDetails?.instructions
      ? { description: joinDetails.instructions }
      : {}),
    url: joinDetails?.url ?? eventPageUrl,
    productId: "songwritersinseattle.com/ics",
  });

  if (error || !value) {
    throw new Response("Could not generate calendar file", { status: 500 });
  }

  const filename = `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.ics`;

  return new Response(value, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
