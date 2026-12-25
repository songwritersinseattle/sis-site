import { redirect } from "react-router";
import { Route } from "./+types/show";

// Recovers the old /admin/showcases/:seriesId URL (renamed to
// /admin/series/:seriesId once the series-admin UI was generalized beyond
// the Showcase category).
export function loader({ params }: Route.LoaderArgs) {
  return redirect(`/admin/series/${params.seriesId}`, 301);
}
