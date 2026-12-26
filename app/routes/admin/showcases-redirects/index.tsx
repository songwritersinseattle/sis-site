import { redirect } from "react-router";

// Recovers the old /admin/showcases URL (renamed to /admin/events/series once the
// series-admin UI was generalized beyond the Showcase category).
export function loader() {
  return redirect("/admin/events/series", 301);
}
