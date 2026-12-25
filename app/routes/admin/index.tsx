import { redirect } from "react-router";
import { getAbility } from "~/lib/ability.server";
import { Route } from "./+types/index";

export async function loader({ context }: Route.LoaderArgs) {
  const ability = await getAbility(context);

  if (ability.canAll("manage", "User")) {
    return redirect("/admin/users");
  }
  if (ability.canAll("manage", "EventSeries")) {
    return redirect("/admin/series");
  }
  if (ability.canAll("manage", "Banner")) {
    return redirect("/admin/banners");
  }
  throw new Response("Forbidden", { status: 403 });
}
