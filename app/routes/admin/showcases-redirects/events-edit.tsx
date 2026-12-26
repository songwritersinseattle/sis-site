import { redirect } from "react-router";
import { Route } from "./+types/events-edit";

// Recovers the old /admin/showcases/:seriesId/events/:eventId/edit URL —
// first renamed to /admin/events/series/... once the series-admin UI was
// generalized beyond the Showcase category, then straight to the event's
// real management page once that admin-only duplicate was retired (#290).
export function loader({ params }: Route.LoaderArgs) {
  return redirect(`/events/${params.eventId}/manage`, 301);
}
