import { env } from "~/lib/env";

const SITEVERIFY_URL =
  "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/**
 * Verifies a Cloudflare Turnstile token directly, for endpoints better-auth's
 * own `captcha` plugin can't cleanly gate. That plugin matches by pathname
 * alone, and passkey registration (`/passkey/generate-register-options`) is
 * shared between the new unauthenticated passkey-first-signup flow (needs
 * captcha protection) and the existing authenticated "add a passkey"
 * settings flow (#253, must never require one) — the plugin can't tell
 * those two apart, so auth.server.tsx's passkey registration.resolveUser
 * calls this by hand instead, only on the unauthenticated path.
 */
export async function verifyTurnstileToken(token: string): Promise<boolean> {
  // Same "opt in only if configured" behavior as the captcha plugin itself
  // (see auth.server.tsx) — unset in local dev, where there's no Turnstile
  // widget to produce a token in the first place.
  if (!env.TURNSTILE_SECRET_KEY) return true;

  const response = await fetch(SITEVERIFY_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      secret: env.TURNSTILE_SECRET_KEY,
      response: token,
    }),
  });

  if (!response.ok) return false;

  const data = (await response.json()) as { success: boolean };
  return data.success;
}
