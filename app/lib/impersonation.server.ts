/**
 * Superadmins viewing the site as another member (#654), so a permission
 * change can be checked as the member it affects. A session is read-only (see
 * `readOnlyWhileImpersonatingMiddleware`), lasts an hour, and is audited here.
 *
 * better-auth's admin plugin has an impersonation endpoint, but it decides who
 * may use it from its own role column, which we don't use (our roles are in
 * `user_roles` and checked as abilities). So the session is created here,
 * after an ability check, the same way the plugin does it: its
 * `/admin/stop-impersonating` works on it as is, because that endpoint only
 * needs `session.impersonatedBy` and the `admin_session` cookie set below.
 */
import type { BetterAuthPlugin } from "better-auth";
import {
  APIError,
  createAuthEndpoint,
  createAuthMiddleware,
  getSessionFromCtx,
  sessionMiddleware,
} from "better-auth/api";
import { deleteSessionCookie, setSessionCookie } from "better-auth/cookies";
import { z } from "zod";
import { db, type DbOrTx } from "~/lib/db";
import { buildAbility } from "~/lib/ability.server";
import type { AuthUser } from "~/lib/auth-context";
import { impersonatedByOf } from "~/lib/impersonation";
import { getUserWithRoles } from "~/lib/auth-user.server";
import {
  endOpenImpersonation,
  insertImpersonation,
} from "~/lib/repositories/impersonations.server";
import { findUserIdAndName } from "~/lib/repositories/user.server";

export const IMPERSONATION_SECONDS = 60 * 60;

export type ImpersonationDecision =
  | { allowed: true; target: AuthUser }
  | { allowed: false; reason: "forbidden" | "not_found" };

/**
 * Whether `adminUserId` may view the site as `targetUserId`. A user who can't
 * impersonate anyone is told "forbidden" whatever the id, so this can't be
 * used to find out which ids exist.
 */
export async function decideImpersonation(
  adminUserId: string,
  targetUserId: string,
  dbOrTx: DbOrTx = db,
): Promise<ImpersonationDecision> {
  const admin = await getUserWithRoles(adminUserId, dbOrTx);
  if (!admin) return { allowed: false, reason: "forbidden" };

  const ability = await buildAbility(admin, dbOrTx);
  if (!ability.canAny("create", "Impersonation")) {
    return { allowed: false, reason: "forbidden" };
  }

  const target = await getUserWithRoles(targetUserId, dbOrTx);
  if (!target) return { allowed: false, reason: "not_found" };
  if (
    !ability.canOne("create", "Impersonation", {
      targetUserId: target.id,
      targetRoles: target.roles,
    })
  ) {
    return { allowed: false, reason: "forbidden" };
  }
  return { allowed: true, target };
}

export async function recordImpersonationStarted(
  values: {
    sessionId: string;
    adminUserId: string;
    targetUserId: string;
    expiresAt: Date;
  },
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await insertImpersonation(dbOrTx, values);
}

/** Closes the audit row for a session, if it is one and is still open. */
export async function recordImpersonationEnded(
  sessionId: string,
  endedAt: Date = new Date(),
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await endOpenImpersonation(dbOrTx, sessionId, endedAt);
}

/** The member an impersonation session is acting as, for the banner. */
export async function getImpersonationBanner(
  adminUserId: string,
  dbOrTx: DbOrTx = db,
): Promise<{ id: string; name: string } | null> {
  const admin = await findUserIdAndName(dbOrTx, adminUserId);
  return admin ?? null;
}

/**
 * Adds POST /api/auth/impersonation/start `{ userId }`. It replaces the
 * visitor's session with an hour-long one for that member, remembering their
 * own in the `admin_session` cookie for /admin/stop-impersonating.
 */
export function impersonation() {
  return {
    id: "impersonation",
    endpoints: {
      startImpersonation: createAuthEndpoint(
        "/impersonation/start",
        {
          method: "POST",
          body: z.object({ userId: z.string().min(1) }),
          use: [sessionMiddleware],
        },
        async (ctx) => {
          const { session, user: admin } = ctx.context.session;
          if (impersonatedByOf(session)) {
            throw APIError.fromStatus("FORBIDDEN", {
              message: "Stop impersonating before starting another.",
            });
          }

          const decision = await decideImpersonation(admin.id, ctx.body.userId);
          if (!decision.allowed) {
            throw decision.reason === "not_found"
              ? APIError.fromStatus("NOT_FOUND", { message: "No such user." })
              : APIError.fromStatus("FORBIDDEN", {
                  message: "You can't view the site as this user.",
                });
          }

          const targetUser = await ctx.context.internalAdapter.findUserById(
            decision.target.id,
          );
          if (!targetUser) {
            throw APIError.fromStatus("NOT_FOUND", {
              message: "No such user.",
            });
          }

          const expiresAt = new Date(Date.now() + IMPERSONATION_SECONDS * 1000);
          const impersonationSession =
            await ctx.context.internalAdapter.createSession(
              targetUser.id,
              true,
              { impersonatedBy: admin.id, expiresAt },
              true,
            );
          if (!impersonationSession) {
            throw APIError.fromStatus("INTERNAL_SERVER_ERROR", {
              message: "Couldn't start the session.",
            });
          }
          await recordImpersonationStarted({
            sessionId: impersonationSession.id,
            adminUserId: admin.id,
            targetUserId: targetUser.id,
            expiresAt,
          });

          // Swap the cookies the way the admin plugin does, so its stop
          // endpoint can put the admin's own session back.
          const authCookies = ctx.context.authCookies;
          deleteSessionCookie(ctx);
          const dontRememberMe = await ctx.getSignedCookie(
            authCookies.dontRememberToken.name,
            ctx.context.secret,
          );
          const adminCookie = ctx.context.createAuthCookie("admin_session");
          await ctx.setSignedCookie(
            adminCookie.name,
            `${session.token}:${dontRememberMe || ""}`,
            ctx.context.secret,
            authCookies.sessionToken.attributes,
          );
          await setSessionCookie(
            ctx,
            { session: impersonationSession, user: targetUser },
            true,
          );

          return ctx.json({ ok: true, expiresAt });
        },
      ),
    },
    hooks: {
      before: [
        {
          // Stopping, and signing out, both delete the impersonation
          // session, so close its audit row before it goes.
          matcher: (ctx) =>
            ctx.path === "/admin/stop-impersonating" ||
            ctx.path === "/sign-out",
          handler: createAuthMiddleware(async (ctx) => {
            const current = await getSessionFromCtx(ctx);
            if (current && impersonatedByOf(current.session)) {
              await recordImpersonationEnded(current.session.id);
            }
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}
