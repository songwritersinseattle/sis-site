import { betterAuth } from "better-auth";
import { getSessionFromCtx } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { admin, captcha } from "better-auth/plugins";
import { impersonation } from "~/lib/impersonation.server";
import { passkey } from "@better-auth/passkey";
import { db } from "~/lib/db";
import * as AuthSchema from "~/lib/db/authSchema";
import { mailTransport } from "~/lib/mail.server";
import { env } from "~/lib/env";
import { VIEWER_IP_HEADER } from "~/lib/viewerIp";
import { sendTemplatedMail } from "~/emails/send";
import { ResetPassword } from "~/emails/templates/ResetPassword.server";
import { VerifyEmail } from "~/emails/templates/VerifyEmail.server";
import { ChangeEmailConfirmation } from "~/emails/templates/ChangeEmailConfirmation.server";
import { verifyTurnstileToken } from "~/lib/turnstile.server";
import {
  resolvePasskeySignupUser,
  createPasskeySignupUser,
} from "~/lib/passkeySignup.server";
import { attachStoredObject } from "~/lib/attachments.server";
import { cacheExternalAvatar } from "~/lib/avatarCache.server";
import { fileStore } from "~/lib/storage.server";
import { sendExistingAccountNotice } from "~/lib/existingAccountNotice.server";
import { logAuthMessage } from "~/lib/authLogging.server";
import { updateUser } from "~/lib/repositories/user.server";
import { currentSecret } from "@ballast-js/auth/better-auth";

export const auth = betterAuth({
  // Passed here because Better Auth otherwise reads it from the environment, where a linked secret isn't
  secret: currentSecret(env.BETTER_AUTH_SECRET),
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: AuthSchema,
  }),
  // better-auth catches many of its own failures and only logs them.
  logger: { log: logAuthMessage },
  // Without this, a failed OAuth sign-in (e.g. account_not_linked, when an
  // email/password account with the same email exists but isn't verified
  // yet) falls through to better-auth's own generic default error page
  // instead of anything we control. LoginUI reads ?error=/?error_description=
  // off this redirect and shows a friendlier, mapped message.
  onAPIError: {
    errorURL: "/login",
  },
  account: {
    accountLinking: {
      // better-auth's Facebook provider never actually reports a real
      // emailVerified signal: its Limited-Login (ID token) path hardcodes
      // `false`, and its Graph API path only requests id/name/email/picture
      // — never email_verified — so that field is always undefined there
      // too (see node_modules/@better-auth/core/dist/social-providers/
      // facebook.mjs). Without trusting Facebook explicitly, ANY Facebook
      // sign-in that matches an existing account (regardless of that
      // account's own verification status) is unconditionally rejected as
      // "account not linked" — this isn't an edge case, it's every time.
      // Google and Apple aren't listed here because their providers read a
      // real email_verified claim from each provider's own ID token, so
      // they already work correctly without being marked trusted.
      trustedProviders: ["facebook"],
    },
  },
  socialProviders: {
    google: {
      clientId: env.AUTH_GOOGLE_ID,
      clientSecret: env.AUTH_GOOGLE_SECRET,
    },
    // Facebook and Apple are optional until OAuth apps are registered with
    // each provider (#253) — see agent-docs/environment-variables.md.
    ...(env.AUTH_FACEBOOK_ID && env.AUTH_FACEBOOK_SECRET
      ? {
          facebook: {
            clientId: env.AUTH_FACEBOOK_ID,
            clientSecret: env.AUTH_FACEBOOK_SECRET,
          },
        }
      : {}),
    ...(env.AUTH_APPLE_ID && env.AUTH_APPLE_SECRET
      ? {
          apple: {
            clientId: env.AUTH_APPLE_ID,
            clientSecret: env.AUTH_APPLE_SECRET,
          },
        }
      : {}),
  },
  plugins: [
    // Return-visit shortcut (Face ID/Touch ID/Windows Hello), either
    // enrolled from an already-authenticated session (Settings → "Add a
    // passkey", #253) or, per registration below, as a passkey-first way to
    // create a brand new account from /signup (#261).
    passkey({
      rpName: "Songwriters in Seattle",
      ...(env.AUTH_RP_ID ? { rpID: env.AUTH_RP_ID } : {}),
      registration: {
        requireSession: false,
        // Only actually reached when there's no active session — an
        // existing user adding a passkey from Settings always has one, so
        // that flow short-circuits past this and is completely unaffected
        // (see @better-auth/passkey's resolveRegistrationUser). Exclusively
        // the new-account signup path (#261) — the real logic lives in
        // passkeySignup.server.ts so it's testable without the full
        // better-auth request pipeline; this just adapts it to the
        // plugin's ctx shape.
        resolveUser: ({ ctx, context }) =>
          resolvePasskeySignupUser(context, {
            findUserByEmail: (email) =>
              ctx.context.internalAdapter.findUserByEmail(email),
            verifyTurnstileToken,
          }),
        // Unlike resolveUser above, the plugin calls afterVerification
        // unconditionally on every successful registration — including the
        // authenticated Settings "add a passkey" flow (#253) — so it can't
        // assume "no context" means "new-account signup" the way resolveUser
        // can. Skipping it here when a session exists lets the plugin fall
        // through to its own default (attribute the passkey to
        // userData.id, which generate-register-options already set to the
        // session user's id) instead of misreading the missing signup
        // context as INVALID_SIGNUP_DETAILS.
        afterVerification: async ({ ctx, context }) => {
          if (await getSessionFromCtx(ctx)) return;

          return createPasskeySignupUser(context, {
            findUserByEmail: (email) =>
              ctx.context.internalAdapter.findUserByEmail(email),
            createUser: (data) =>
              ctx.context.internalAdapter.createUser(data, {
                method: "passkey",
              }),
            // Explicit return type breaks an otherwise-circular inference:
            // this closure references `auth`, which is still being defined
            // by this very call to betterAuth().
            sendVerificationEmail: async (email: string): Promise<void> => {
              await auth.api.sendVerificationEmail({ body: { email } });
            },
          });
        },
      },
    }),
    // Adds banned/banReason/banExpires to `user` (and enforces them on
    // sign-in automatically) so the admin user list can bulk-deactivate
    // accounts. We don't use this plugin's own role/adminRoles authorization
    // model or most of its endpoints — admin routes gate on abilities
    // (app/lib/abilities.ts) and write banned directly via Drizzle, the same
    // way user-detail.tsx already handles roles/deletion. The exception is
    // /admin/stop-impersonating, which needs no role: see impersonation().
    admin(),
    // "View as this member" for superadmins (#654). Starting a session is ours
    // because the admin plugin's endpoint checks its own role column; stopping
    // is the admin plugin's.
    impersonation(),
    // Only /sign-up/email — login and password-reset aren't yet wired up
    // with a Turnstile widget on the client, and enabling the plugin for
    // them here would just make those flows reject every request with
    // MISSING_RESPONSE.
    ...(env.TURNSTILE_SECRET_KEY
      ? [
          captcha({
            provider: "cloudflare-turnstile",
            secretKey: env.TURNSTILE_SECRET_KEY,
            endpoints: ["/sign-up/email"],
          }),
        ]
      : []),
  ],
  // /sign-up/email and /passkey/generate-register-options otherwise only
  // get better-auth's default 100 req/10s limit. Captcha (Turnstile for
  // email/password via the plugin below, hand-verified in resolveUser
  // above for passkey signup) is the main defense against bot signups;
  // these custom rules just bound how fast one IP can retry either path.
  // The limits are on only where NODE_ENV is "production", and are counted in each Lambda instance separately
  advanced: { ipAddress: { ipAddressHeaders: [VIEWER_IP_HEADER] } },
  rateLimit: {
    customRules: {
      "/sign-up/email": { window: 60, max: 5 },
      "/passkey/generate-register-options": { window: 60, max: 5 },
    },
  },
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: true,
    async onExistingUserSignUp({ user }, request) {
      await sendExistingAccountNotice(
        user.email,
        request ? new URL(request.url).origin : undefined,
      );
    },
    async sendResetPassword(data, _request) {
      await sendTemplatedMail({
        transport: mailTransport,
        to: data.user.email,
        subject: "Reset your password on songwritersinseattle.com",
        element: <ResetPassword url={data.url} />,
      });
    },
  },
  emailVerification: {
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
    async sendVerificationEmail(data, _request) {
      await sendTemplatedMail({
        transport: mailTransport,
        to: data.user.email,
        subject: "Please verify your email address on songwritersinseattle.com",
        element: <VerifyEmail url={data.url} />,
      });
    },
  },
  user: {
    changeEmail: {
      enabled: true,
      // Sent to the OLD address so an attacker with a hijacked session can't
      // silently redirect the account to an inbox they control — the actual
      // owner sees this and can react before anything changes. Confirming
      // this email sends a second verification link to the new address,
      // which is what actually flips user.email in the DB.
      async sendChangeEmailConfirmation(data, _request) {
        await sendTemplatedMail({
          transport: mailTransport,
          to: data.user.email,
          subject: "Confirm your email change on songwritersinseattle.com",
          element: (
            <ChangeEmailConfirmation
              oldEmail={data.user.email}
              newEmail={data.newEmail}
              url={data.url}
            />
          ),
        });
      },
    },
  },
  databaseHooks: {
    user: {
      create: {
        // An OAuth signup (Google/Facebook) arrives here with `image` set
        // to the provider's own hotlinked photo URL — better-auth's
        // default, and never touched again on later sign-ins since we
        // don't set overrideUserInfoOnSignIn. Re-host it in our own S3
        // bucket before the row is ever written, so every account's
        // `image` is one of ours from the start (#337) rather than a
        // provider CDN URL that rate-limits bursts of concurrent loads
        // (the member directory) or can expire/rotate on its own. Returns
        // nothing (leaving `image` as-is) whenever caching isn't
        // possible/needed — a password/passkey signup with no `image`, or
        // a fetch/upload failure — so this can never block account
        // creation.
        async before(user) {
          const cachedImage = await cacheExternalAvatar(user.image);
          if (!cachedImage) return;
          return { data: { ...user, image: cachedImage } };
        },
        // Now that the row exists, make the re-hosted avatar the member's
        // profile photo attachment, which is where photos are read from
        // (#496), and clear the `image` column so it isn't a second copy.
        // Like `before`, this can never block account creation.
        async after(user) {
          const key = user.image ? fileStore.keyFromUrl(user.image) : null;
          if (!key) return;
          try {
            const result = await attachStoredObject({
              recordType: "user",
              recordId: user.id,
              name: "photo",
              key,
              createdById: user.id,
            });
            if ("error" in result) {
              console.error(
                `Couldn't attach signup avatar for ${user.id}: ${result.error}`,
              );
              return;
            }
            await updateUser(db, user.id, { image: null });
          } catch (err) {
            console.error(`Couldn't attach signup avatar for ${user.id}:`, err);
          }
        },
      },
    },
  },
});
