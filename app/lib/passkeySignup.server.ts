import { APIError, BASE_ERROR_CODES } from "@better-auth/core/error";
import { z } from "zod";

// Carried on the `context` param that round-trips through a passkey
// registration ceremony (see the passkey() plugin config in auth.server.tsx)
// — the only channel available to get the signup form's name/email from
// generate-register-options through to afterVerification, since neither
// endpoint's own request shape has room for them (#261).
const passkeySignupContextSchema = z.object({
  name: z.string().trim().min(1),
  email: z.email(),
  // Only read by resolvePasskeySignupUser below — createPasskeySignupUser
  // re-parses the same context but never needs to check it again. No
  // `.min(1)` — the client always sends this key (its state defaults to
  // "" until a Turnstile widget actually produces a token, and never does
  // at all when Turnstile isn't configured), so an empty string has to
  // parse successfully here too; resolvePasskeySignupUser treats "" the
  // same as "absent" when it checks this.
  turnstileToken: z.string().optional(),
});

function invalidSignupDetails() {
  return APIError.from("BAD_REQUEST", {
    code: "INVALID_SIGNUP_DETAILS",
    message: "Name and email are required to sign up with a passkey.",
  });
}

export function parsePasskeySignupContext(context: string | null | undefined) {
  if (!context) throw invalidSignupDetails();

  let parsed: unknown;
  try {
    parsed = JSON.parse(context);
  } catch {
    throw invalidSignupDetails();
  }

  const result = passkeySignupContextSchema.safeParse(parsed);
  if (!result.success) throw invalidSignupDetails();

  return result.data;
}

function alreadyExistsError() {
  return APIError.from(
    "UNPROCESSABLE_ENTITY",
    BASE_ERROR_CODES.USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL,
  );
}

/**
 * The passkey() plugin's `registration.resolveUser` — only reached when
 * there's no active session (an existing user adding a passkey from
 * Settings, #253, always has one and short-circuits past this entirely; see
 * @better-auth/passkey's resolveRegistrationUser). Exclusively the
 * new-account passkey-first signup path (#261).
 */
export async function resolvePasskeySignupUser(
  context: string | null | undefined,
  deps: {
    findUserByEmail: (email: string) => Promise<unknown>;
    verifyTurnstileToken: (token: string) => Promise<boolean>;
  },
) {
  const { name, email, turnstileToken } = parsePasskeySignupContext(context);

  // better-auth's own captcha plugin (see auth.server.tsx) gates by
  // pathname alone, which can't tell this unauthenticated signup call to
  // /passkey/generate-register-options apart from the Settings "add a
  // passkey" call to that same endpoint — verify by hand here instead, so
  // only the new-account path is ever gated. Delegate the "not configured"
  // case (e.g. local dev, no Turnstile widget ever rendered client-side) to
  // verifyTurnstileToken itself rather than pre-checking turnstileToken's
  // truthiness here too — a stricter local check would reject every
  // request in that case, since there's never a token to send.
  if (!(await deps.verifyTurnstileToken(turnstileToken ?? ""))) {
    throw APIError.from("BAD_REQUEST", {
      code: "CAPTCHA_FAILED",
      message: "Captcha verification failed. Please try again.",
    });
  }

  if (await deps.findUserByEmail(email)) throw alreadyExistsError();

  // Just a WebAuthn ceremony identifier at this point — never looked up as
  // a real user row. persistRegistration only does that with whatever id
  // createPasskeySignupUser below returns.
  return { id: crypto.randomUUID(), name, displayName: name };
}

/**
 * The passkey() plugin's `registration.afterVerification` — like
 * resolveUser above, only reached on the new-account passkey-first signup
 * path, never the Settings "add a passkey" flow.
 */
export async function createPasskeySignupUser(
  context: string | null | undefined,
  deps: {
    findUserByEmail: (email: string) => Promise<unknown>;
    createUser: (data: {
      name: string;
      email: string;
      emailVerified: boolean;
    }) => Promise<{ id: string }>;
    sendVerificationEmail: (email: string) => Promise<void>;
  },
) {
  const { name, email } = parsePasskeySignupContext(context);

  // Re-checks the same thing resolvePasskeySignupUser already checked, in
  // case of a race between the two calls (e.g. two ceremonies for the same
  // email completing concurrently, or an email/password signup landing in
  // between) — falls through to the `user.email` unique constraint if it
  // somehow still races past this too (see CLAUDE.md: let DB conflicts
  // throw rather than silently overwrite).
  if (await deps.findUserByEmail(email)) throw alreadyExistsError();

  const newUser = await deps.createUser({ name, email, emailVerified: false });

  // The account already gets a working session below via the passkey
  // ceremony itself — same reasoning as OAuth sign-in, where proof of a
  // real credential (a provider account there, a real authenticator here)
  // is trusted enough to skip gating login on email verification the way
  // emailAndPassword does. This just confirms the email address itself,
  // asynchronously — a delivery failure here shouldn't fail an
  // otherwise-successful signup.
  deps.sendVerificationEmail(email).catch((err: unknown) => {
    console.error("Failed to send passkey-signup verification email", err);
  });

  // Not `name` — the plugin's own `name` return field labels the *passkey
  // credential* itself (e.g. "MacBook Touch ID"), not the account.
  return { userId: newUser.id };
}
