import { betterAuthSessions } from "@ballast-js/auth/better-auth";
import {
  authSessionMiddleware,
  createAuthGuards,
} from "@ballast-js/auth/server";
import type { MiddlewareFunction } from "react-router";
import { redirect } from "react-router";
import { auth } from "~/lib/auth.server";
import { getUserWithRoles } from "~/lib/auth-user.server";
import { authContexts, userContext, sessionContext } from "~/lib/auth-context";
import { env } from "~/lib/env";
import { impersonatedByOf } from "~/lib/impersonation";
import type { AbilitySubject, Action } from "~/lib/abilities";
import { getAbility } from "~/lib/ability.server";
import { ACCOUNT_SETUP_EXEMPT_PATHS } from "~/lib/account-setup-exempt-paths";

/**
 * Loads the session from Better Auth and sets userContext and sessionContext, so it must run before any middleware
 * that reads them. It also keeps people signed in while BETTER_AUTH_SECRET is rotated (see sis-infra's
 * docs/rotating-the-better-auth-secret.md).
 */
export const authMiddleware = authSessionMiddleware(authContexts, {
  sessions: betterAuthSessions(auth, { secret: env.BETTER_AUTH_SECRET }),
  loadUser: ({ user }) => getUserWithRoles(user.id),
});

const signInPath = (returnTo: string) =>
  `/login?redirect=${encodeURIComponent(returnTo)}`;

/** Both must be chained after authMiddleware. noAuthMiddleware is for login/signup pages. */
export const {
  requireSignedIn: requireAuthMiddleware,
  signedOutOnly: noAuthMiddleware,
} = createAuthGuards(authContexts, { signInPath });

/**
 * What an impersonation session may still send besides reading: stopping, and
 * signing out (both end it).
 */
const IMPERSONATION_WRITE_ALLOWLIST = [
  "/api/auth/admin/stop-impersonating",
  "/api/auth/sign-out",
];

/**
 * An impersonation session (#654) is for looking, not for acting as the
 * member: every request that isn't a read is refused, which covers payments,
 * messages, comments, changing the account's email or password, and deleting
 * it, with nothing to remember to guard. Must be chained after authMiddleware.
 */
export const readOnlyWhileImpersonatingMiddleware: MiddlewareFunction<
  Response
> = async ({ request, context, url }) => {
  if (!impersonatedByOf(context.get(sessionContext))) return;
  if (["GET", "HEAD", "OPTIONS"].includes(request.method)) return;

  // The client fetches a route's data from "<pathname>.data".
  const pathname = url.pathname.replace(/\.data$/, "");
  if (IMPERSONATION_WRITE_ALLOWLIST.includes(pathname)) return;

  return new Response(
    "You are viewing the site as another member, which is read-only. Stop viewing as them to make changes.",
    { status: 403 },
  );
};

/**
 * Middleware that redirects a signed-in user to /account-setup (#237) until
 * they've completed or explicitly skipped that flow. Must be chained after
 * authMiddleware. Registered at the root route so it runs for every request
 * — new users should hit this on their very next page view regardless of
 * where they land after signup/email verification.
 */
export const accountSetupMiddleware: MiddlewareFunction<Response> = async ({
  context,
  url,
}) => {
  const user = context.get(userContext);
  if (!user || user.accountSetupCompletedAt) return;
  // An admin viewing as someone who hasn't finished setting up should see
  // their pages, not be sent through the member's setup flow.
  if (impersonatedByOf(context.get(sessionContext))) return;

  // React Router's single-fetch client requests a route's data from
  // "<pathname>.data" (e.g. "/account-setup.data") rather than "<pathname>"
  // — strip that suffix before matching, or every loader/revalidation call
  // on the exempt paths themselves would still get redirected, sending the
  // client right back into another .data fetch of the redirect target
  // (infinite loop).
  const pathname = url.pathname.replace(/\.data$/, "");
  if (
    ACCOUNT_SETUP_EXEMPT_PATHS.includes(pathname) ||
    pathname.startsWith("/api/")
  ) {
    return;
  }

  return redirect("/account-setup");
};

/**
 * Middleware factory that requires the current user's ability to allow an
 * action on every record of a type (`canAll`, see ~/lib/abilities), e.g.
 * `requireCanAllMiddleware("manage", "Banner")`. It gates a whole route tree,
 * so it never asks about one record: that belongs in the loader or action,
 * with `assertCanOne`. Must be chained after authMiddleware.
 */
export function requireCanAllMiddleware(
  action: Action,
  type: AbilitySubject,
): MiddlewareFunction<Response> {
  return async (args, next) => {
    const signIn = await requireAuthMiddleware(args, next);
    if (signIn) return signIn;

    const { context } = args;
    const ability = await getAbility(context);
    if (!ability.canAll(action, type)) {
      return new Response("Forbidden", { status: 403 });
    }
  };
}
