import { userContext } from "~/lib/auth-context";
import { assertCanReviewRequest } from "~/lib/events/eventAbility.server";
import { getReassignmentTargets } from "~/lib/events/requestReassignment.server";
import { Route } from "./+types/registration-request-reassignment-targets";

export async function loader({ request, context }: Route.LoaderArgs) {
  const currentUser = context.get(userContext);
  const url = new URL(request.url);
  const requestId = Number(url.searchParams.get("requestId"));
  if (isNaN(requestId)) throw new Response("Bad Request", { status: 400 });

  await assertCanReviewRequest(currentUser, requestId);

  const targets = await getReassignmentTargets(requestId);
  return Response.json({ targets });
}
