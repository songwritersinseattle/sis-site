import { Outlet } from "react-router";
import { requireCanAllMiddleware } from "~/lib/auth-middleware";

export const middleware = [requireCanAllMiddleware("manage", "Page")];

export default function PagesLayout() {
  return <Outlet />;
}
