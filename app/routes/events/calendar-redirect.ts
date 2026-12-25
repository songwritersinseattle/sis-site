import { redirect } from "react-router";
import { Route } from "./+types/calendar-redirect";

/** Keeps old calendar links and bookmarks working, filters and month included. */
export function loader({ request }: Route.LoaderArgs) {
  return redirect(`/events${new URL(request.url).search}`, 301);
}
