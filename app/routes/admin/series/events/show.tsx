import { redirect } from "react-router";
import { Route } from "./+types/show";

// This page used to duplicate events/manage.tsx's functionality behind
// admin/series-layout.tsx's strict site-admin-only gate (#290) — manage.tsx
// already does everything this page did (and more, e.g. generic tier
// capacity/pricing rather than a "Performer"-only special case), and does
// its own manage-event ability check, so a plain redirect is the one real
// implementation left.
export function loader({ params }: Route.LoaderArgs) {
  return redirect(`/events/${params.eventId}/manage`, 301);
}
