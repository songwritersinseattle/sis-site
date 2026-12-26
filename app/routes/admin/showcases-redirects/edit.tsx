import { redirect } from "react-router";
import { Route } from "./+types/edit";

// Recovers the old /admin/showcases/:seriesId/edit URL (renamed to
// /admin/events/series/:seriesId/edit once the series-admin UI was generalized
// beyond the Showcase category).
export function loader({ params }: Route.LoaderArgs) {
  return redirect(`/admin/events/series/${params.seriesId}/edit`, 301);
}
