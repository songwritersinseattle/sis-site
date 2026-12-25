import { redirect } from "react-router";

// Recovers the old /admin/showcases URL (renamed to /admin/series once the
// series-admin UI was generalized beyond the Showcase category).
export function loader() {
  return redirect("/admin/series", 301);
}
