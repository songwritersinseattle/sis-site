import { Outlet } from "react-router";
import { requireCanAllMiddleware } from "~/lib/auth-middleware";
import { Route } from "./+types/admin";

// authMiddleware already ran as part of root.tsx's middleware chain — no
// need to load the session a second time here.
export const middleware = [requireCanAllMiddleware("access", "Admin")];

export function meta(_args: Route.MetaArgs) {
  return [{ title: "Admin – Songwriters in Seattle" }];
}

// The section links are the Admin menu in the navigation bar.
export default function AdminLayout() {
  return (
    <div className="max-w-[80rem] mx-auto px-4 md:px-8">
      <Outlet />
    </div>
  );
}
