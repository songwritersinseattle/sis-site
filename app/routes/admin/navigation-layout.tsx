import { Outlet } from "react-router";
import { requireCanAllMiddleware } from "~/lib/auth-middleware";

export const middleware = [requireCanAllMiddleware("manage", "NavigationItem")];

export default function NavigationLayout() {
  return <Outlet />;
}
