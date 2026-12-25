import type { AuthUser } from "~/lib/auth-context";
import type { AppAbility } from "~/lib/abilities";
import { CurrentUserResponseData } from "~/lib/api-types/current-user";

/**
 * The current-user payload for a signed-in user. Parses (rather than passes
 * the user through) so only the contract fields — never emailVerified,
 * stripeCustomerId or timestamps — go out over the wire, and adds the
 * ability's rules so the client can make the same checks the server does.
 */
export function toCurrentUserResponseData(
  authUser: AuthUser,
  ability: AppAbility,
  impersonatedBy?: { id: string; name: string } | null,
) {
  return CurrentUserResponseData.parse({
    ...authUser,
    abilityRules: ability.rules,
    impersonatedBy,
  });
}
