import { Outlet } from "react-router";
import { requireCanAllMiddleware } from "~/lib/auth-middleware";

export const middleware = [requireCanAllMiddleware("manage", "Banner")];

export default function BannersLayout() {
  return <Outlet />;
}
