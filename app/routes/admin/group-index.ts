import { redirect } from "react-router";
import { adminGroups } from "~/components/adminNavigation";
import { getAbility } from "~/lib/ability.server";
import type { Route } from "./+types/group-index";

// A group with no page of its own (/admin/cms) opens on its first tab.
export async function loader({ context, url }: Route.LoaderArgs) {
  const group = adminGroups(await getAbility(context)).find(
    ({ base }) => url.pathname.replace(/\/$/, "") === base,
  );
  if (!group) throw new Response("Forbidden", { status: 403 });
  return redirect(group.tabs[0]!.path);
}
