import { userContext } from "~/lib/auth-context";
import { isAnyHost } from "~/lib/events/hosts.server";
import { getAbility } from "~/lib/ability.server";
import { searchUsers, type PublicUserSearchResult } from "~/lib/users.server";
import { Route } from "./+types/user-search";

// Two trust tiers (#269): a site-wide admin gets full results including
// email. An event/series host — anywhere, not necessarily on the event/
// series they're currently granting on — can still search by name to find
// someone, but the response omits email: hosting implies enough
// trustedness to search, not enough to read back another member's email
// address. A signed-in member who hosts nothing gets neither.
export async function loader({ request, context }: Route.LoaderArgs) {
  const currentUser = context.get(userContext);
  const isAdmin =
    currentUser != null &&
    (await getAbility(context)).canAll("manage", "EventSeries");
  if (!currentUser || (!isAdmin && !(await isAnyHost(currentUser.id)))) {
    throw new Response("Forbidden", { status: 403 });
  }

  const url = new URL(request.url);
  const query = url.searchParams.get("q") ?? "";
  const results = await searchUsers(query);

  const publicResults: PublicUserSearchResult[] = isAdmin
    ? results
    : results.map(({ email: _email, ...rest }) => rest);

  return Response.json({ results: publicResults });
}
