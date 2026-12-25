import { Outlet } from "react-router";
import { requireCanAllMiddleware } from "~/lib/auth-middleware";

export const middleware = [
  requireCanAllMiddleware("manage", "ClassifiedCategory"),
];

export default function ClassifiedCategoriesLayout() {
  return <Outlet />;
}
