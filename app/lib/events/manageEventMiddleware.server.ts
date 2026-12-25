import type { MiddlewareFunction } from "react-router";
import { redirect } from "react-router";
import { userContext } from "~/lib/auth-context";
import { loadEvent } from "~/lib/events/loadEvent.server";
import { assertCanOne } from "~/lib/ability.server";
import { getEventAbility } from "~/lib/events/eventAbility.server";
import { manageEventContext } from "~/lib/events/manageEventContext";

/**
 * Lives here rather than inline in manage-layout.tsx: a route module's
 * non-blessed named exports (anything but loader/action/middleware/headers)
 * don't get stripped from the client bundle, so a plain function here that
 * imports loadEvent.server would drag server-only code into the client and
 * fail to build. Kept as its own testable export, the same pattern
 * auth-middleware.ts already uses for the same reason.
 */
export const manageEventMiddleware: MiddlewareFunction<Response> = async ({
  params,
  context,
  url,
}) => {
  const eventId = Number(params.eventId);
  if (isNaN(eventId)) throw new Response("Not Found", { status: 404 });

  const currentUser = context.get(userContext);
  if (!currentUser) {
    return redirect(
      `/login?redirect=${encodeURIComponent(url.pathname + url.search)}`,
    );
  }

  const loaded = await loadEvent(eventId);
  if (!loaded) throw new Response("Not Found", { status: 404 });

  const ability = await getEventAbility(context, eventId);
  assertCanOne(ability, "manage", "Event", { id: eventId });

  context.set(manageEventContext, {
    ...loaded,
    canManageGrants: ability.canAll("manage", "EventSeries"),
  });
};
