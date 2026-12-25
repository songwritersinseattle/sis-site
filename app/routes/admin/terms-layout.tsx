import { Outlet } from "react-router";
import { requireCanAllMiddleware } from "~/lib/auth-middleware";

export const middleware = [requireCanAllMiddleware("manage", "Term")];

export default function TermsLayout() {
  return <Outlet />;
}
