import { EventsCalendar } from "~/components/events/browse/EventsCalendar";
import { userContext } from "~/lib/auth-context";
import { loadEventsCalendar } from "~/lib/events/eventsCalendar.server";
import { pageMeta } from "~/lib/pageMeta";
import { Route } from "./+types/month-calendar";

export async function loader({ request, context }: Route.LoaderArgs) {
  return loadEventsCalendar(request, context.get(userContext)?.id);
}

export function meta(_args: Route.MetaArgs) {
  return pageMeta({ title: "Events Calendar", path: "/events" });
}

export default function EventsCalendarPage({
  loaderData,
}: Route.ComponentProps) {
  return <EventsCalendar data={loaderData} calendarPath="/events" />;
}
