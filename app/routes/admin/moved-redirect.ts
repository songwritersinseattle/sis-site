import { redirect } from "react-router";
import { MOVED_ADMIN_SECTIONS } from "./moved-sections";
import type { Route } from "./+types/moved-redirect";

export function loader({ url }: Route.LoaderArgs) {
  const [, , section = "", ...rest] = url.pathname.split("/");
  const moved = MOVED_ADMIN_SECTIONS[section];
  if (!moved) throw new Response("Not Found", { status: 404 });
  return redirect(`/admin/${[moved, ...rest].join("/")}${url.search}`, 301);
}
