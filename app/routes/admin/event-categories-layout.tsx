import { Outlet } from "react-router";
import { requireCanAllMiddleware } from "~/lib/auth-middleware";

export const middleware = [requireCanAllMiddleware("manage", "EventCategory")];

export default function EventCategoriesLayout() {
  return <Outlet />;
}
