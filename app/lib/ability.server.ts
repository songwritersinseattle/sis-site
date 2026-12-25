/**
 * Server-side construction and use of the current user's ability. See
 * agent-docs/authorization.md.
 */
import type { RouterContextProvider } from "react-router";
import { db, type DbOrTx } from "~/lib/db";
import { listGlobalGrantsOfUser } from "~/lib/repositories/capabilityGrants.server";
import { abilityContext, userContext } from "~/lib/auth-context";
import {
  defineAbilitiesFor,
  extendAbility,
  type AbilitySubject,
  type Action,
  type AppAbility,
} from "~/lib/abilities";
import type { UserLike } from "~/lib/abilities";

/**
 * Builds a user's request-wide ability: what their roles give them, plus what
 * a site-wide capability grant gives them. A site-wide `manage_events` grant
 * is a site-wide permission, so it carries the same unconditional rules as the
 * series-admin role (and opens the same admin screens); likewise
 * `review_applications` for reviewing. Rules about one event or series (hosting,
 * grants scoped to them) are not here: they are built per resource, in
 * app/lib/events/eventAbility.server.ts.
 */
export async function buildAbility(
  user: (UserLike & { id: string }) | null | undefined,
  dbOrTx: DbOrTx = db,
): Promise<AppAbility> {
  const base = defineAbilitiesFor(user);
  if (!user) return base;

  const grants = await listGlobalGrantsOfUser(dbOrTx, user.id);
  const held = new Set(grants.map((grant) => grant.capability));
  if (held.size === 0) return base;

  return extendAbility(base, ({ can }) => {
    if (held.has("manage_events")) {
      can("manage", ["EventSeries", "Event"]);
      can("read", "OnlineDetails");
      can("delete", "Registration");
    }
    if (held.has("review_applications")) can("review", "RegistrationRequest");
  });
}

/**
 * The current request's ability, built once and shared by every middleware,
 * loader and action in the request. Always `await` it.
 */
export function getAbility(
  context: Pick<RouterContextProvider, "get" | "set">,
): Promise<AppAbility> {
  let ability = context.get(abilityContext);
  if (!ability) {
    ability = buildAbility(context.get(userContext));
    context.set(abilityContext, ability);
  }
  return ability;
}

/** Throws a 403 response unless the user may do this to every record of the type. */
export function assertCanAll(
  ability: AppAbility,
  action: Action,
  type: AbilitySubject,
): void {
  if (!ability.canAll(action, type)) {
    throw new Response("Forbidden", { status: 403 });
  }
}

/** Throws a 403 response unless the user may do this to this record. */
export function assertCanOne(
  ability: AppAbility,
  action: Action,
  type: AbilitySubject,
  record: object,
): void {
  if (!ability.canOne(action, type, record)) {
    throw new Response("Forbidden", { status: 403 });
  }
}
