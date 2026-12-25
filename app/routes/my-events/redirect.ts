import { redirect } from "react-router";
import { requireAuthMiddleware } from "~/lib/auth-middleware";
import { Route } from "./+types/redirect";

// My Events is now a filter on the events pages; these keep old links working.
export const middleware = [requireAuthMiddleware];

export function loader({ request }: Route.LoaderArgs) {
  const { pathname, searchParams } = new URL(request.url);
  const view = pathname.includes("/past")
    ? "/events/past"
    : pathname.includes("/calendar")
      ? "/events"
      : "/events/upcoming";
  // The old page's "Show cancelled RSVPs" switch was `?cancelled=1`.
  const show =
    searchParams.get("cancelled") === "1" ? "mine-cancelled" : "mine";
  searchParams.delete("cancelled");
  searchParams.set("show", show);
  return redirect(`${view}?${searchParams}`);
}
