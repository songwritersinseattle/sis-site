import { Outlet } from "react-router";
import { requireCanAllMiddleware } from "~/lib/auth-middleware";

export const middleware = [requireCanAllMiddleware("manage", "Coupon")];

export default function CouponsLayout() {
  return <Outlet />;
}
