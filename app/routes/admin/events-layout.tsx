import { Outlet } from "react-router";
import { requireCanAllMiddleware } from "~/lib/auth-middleware";

export const middleware = [requireCanAllMiddleware("manage", "EventSeries")];

export default function AdminEventsLayout() {
  return <Outlet />;
}
