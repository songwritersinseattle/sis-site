import { userContext } from "~/lib/auth-context";
import {
  getOrCreateCalendarFeedToken,
  regenerateCalendarFeedToken,
} from "~/lib/events/calendarFeedToken.server";
import { Route } from "./+types/calendar-feed-token";

/** Creates or replaces the signed-in member's calendar feed link. */
export async function action({ request, context }: Route.ActionArgs) {
  const user = context.get(userContext);
  if (!user) throw new Response("Unauthorized", { status: 401 });

  const actionType = (await request.formData()).get("_action");
  if (actionType === "generateCalendarFeedToken") {
    await getOrCreateCalendarFeedToken(user.id);
  } else if (actionType === "regenerateCalendarFeedToken") {
    await regenerateCalendarFeedToken(user.id);
  } else {
    throw new Response("Bad Request", { status: 400 });
  }
  return null;
}
