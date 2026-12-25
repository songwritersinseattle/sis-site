import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { browserSupportsWebAuthnAutofill } from "@simplewebauthn/browser";
import { authClient } from "~/lib/auth-client";
import { refreshCachedCurrentUser } from "~/lib/client-user-api";
import { AuthForm } from "~/components/auth/AuthForm";
import { TextField } from "~/components/forms/Forms";
import { SocialAuthButtons } from "~/components/auth/SocialAuthButtons";
import { PasskeyIcon } from "~/components/icons/PasskeyIcon";
import { Box } from "~/components/ui/Box";
import { useHydrated } from "~/lib/hooks/useHydrated";
import { useWhenChanged } from "~/lib/hooks/useWhenChanged";

const SOCIAL_PROVIDER_NAMES = {
  google: "Google",
  facebook: "Facebook",
  apple: "Apple",
} as const;

// Friendly text for the OAuth error codes better-auth redirects back to
// /login with (see onAPIError.errorURL in auth.server.tsx). Falls back to a
// generic message for any code not listed here, so a new better-auth error
// type never regresses to a blank or cryptic message.
const OAUTH_ERROR_MESSAGES: Record<string, string> = {
  // Several unrelated conditions all map to this one code (see
  // node_modules/better-auth/dist/oauth2/link-account.mjs) — the target
  // account's email isn't verified, the provider didn't report the email as
  // verified and isn't in our trustedProviders list, or account linking is
  // disabled outright — and the redirect we get doesn't say which. Don't
  // assert a specific cause here; auth.server.tsx's trustedProviders
  // handles the one case we know is otherwise guaranteed (Facebook never
  // reports a verified email), so anyone still hitting this has a real,
  // per-account issue worth asking us about directly.
  account_not_linked:
    "We couldn't automatically connect that account. Try logging in with your email and password instead, or email info@songwritersinseattle.com if this keeps happening.",
  account_already_linked_to_different_user:
    "That social account is already linked to a different Songwriters in Seattle account.",
  email_does_not_match:
    "The email on that social account doesn't match the account you're signed in as.",
  email_not_verified:
    "That provider hasn't verified the email on this account, so we can't use it to sign you in.",
  email_not_found:
    "That provider didn't share an email address with us, so we can't sign you in. Please try a different method.",
};

function oauthErrorMessage(code: string): string {
  return (
    OAUTH_ERROR_MESSAGES[code] ??
    "Something went wrong signing you in with that method. Please try again or use a different one."
  );
}

async function fetchLoginProviderHint(email: string) {
  const response = await fetch(
    `/api/login-provider-hint?email=${encodeURIComponent(email)}`,
  );
  const { provider } = (await response.json()) as { provider: string | null };
  return provider;
}

type Props = {
  hasFacebook: boolean;
  hasApple: boolean;
};

export default function LoginUI({ hasFacebook, hasApple }: Props) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const redirectTo = searchParams.get("redirect") ?? "/";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // The param is only read once hydrated, so the first client render matches
  // the server's markup.
  const hydrated = useHydrated();
  // Only ever react to the error param actually changing (e.g. a fresh failed
  // sign-in redirect) — not to every searchParams identity change, which would
  // otherwise re-show a dismissed error after unrelated navigation changes to
  // the query string.
  useWhenChanged(hydrated ? searchParams.get("error") : null, (oauthError) => {
    if (oauthError) setError(oauthErrorMessage(oauthError));
  });

  useEffect(() => {
    let cancelled = false;

    // "Conditional UI" — arms a passive browser prompt tied to the email
    // field's autocomplete="...webauthn" below (a saved-passkey suggestion
    // in the same dropdown as normal autofill), not a blocking modal. Silent
    // no-op wherever it isn't supported (older/unsupported browsers, or no
    // passkey saved for this site) — this is a convenience shortcut, not the
    // primary way to sign in, so it must never surface an error of its own.
    async function attemptAutofillPasskeyLogin() {
      if (!(await browserSupportsWebAuthnAutofill())) return;

      const { error } = await authClient.signIn.passkey({ autoFill: true });
      if (cancelled || error) return;

      await refreshCachedCurrentUser();
      navigate(redirectTo);
    }

    attemptAutofillPasskeyLogin();

    return () => {
      cancelled = true;
    };
    // Deliberately only runs once on mount, not on every redirectTo/navigate
    // identity change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    const { error } = await authClient.signIn.email({ email, password });

    if (error) {
      const provider = await fetchLoginProviderHint(email);
      setSubmitting(false);
      const providerName =
        provider && provider in SOCIAL_PROVIDER_NAMES
          ? SOCIAL_PROVIDER_NAMES[
              provider as keyof typeof SOCIAL_PROVIDER_NAMES
            ]
          : null;
      setError(
        providerName
          ? `This email is registered via ${providerName}. Try "Log in with ${providerName}" below.`
          : provider === "unclaimed"
            ? 'We already have an account for this email, but no password has been set yet. Use "Forgot your password?" below to set one.'
            : (error.message ?? "Something went wrong. Please try again."),
      );
      return;
    }

    setSubmitting(false);
    await refreshCachedCurrentUser();
    navigate(redirectTo);
  }

  async function handlePasskeyLogin() {
    setError(null);
    const { error } = await authClient.signIn.passkey();

    if (error) {
      setError(error.message ?? "Something went wrong. Please try again.");
      return;
    }

    await refreshCachedCurrentUser();
    navigate(redirectTo);
  }

  return (
    <>
      <AuthForm
        heading="Log in"
        onSubmit={handleSubmit}
        submitting={submitting}
        submitLabel="Log in"
        submittingLabel="Logging in..."
      >
        <TextField
          name="email"
          label="Email"
          type="email"
          required
          autoComplete="username webauthn"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />

        <TextField
          name="password"
          label="Password"
          type="password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </AuthForm>

      {error && (
        <Box variant="danger" className="mt-4">
          {error}
        </Box>
      )}

      <div className="prose mt-6 mb-6">
        <Link to="/forgot-password">Forgot your password?</Link>
        <br />
        <Link to="/signup">Create an account</Link>
      </div>

      <hr className="my-6" />

      <SocialAuthButtons
        hasFacebook={hasFacebook}
        hasApple={hasApple}
        callbackURL={redirectTo}
        actionLabel="Log in"
      >
        <button
          onClick={handlePasskeyLogin}
          className="bg-white border-gray-400 border-2 px-4 py-2 rounded-2xl hover:bg-gray-100 hover:cursor-pointer inline-flex items-center gap-2"
        >
          <PasskeyIcon />
          Log in with a passkey
        </button>
      </SocialAuthButtons>
    </>
  );
}
