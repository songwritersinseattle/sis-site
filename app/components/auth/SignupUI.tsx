import { useState } from "react";
import { Link } from "react-router";
import { Turnstile } from "@marsidev/react-turnstile";
import { authClient } from "~/lib/auth-client";
import { AuthForm } from "~/components/auth/AuthForm";
import { TextField } from "~/components/forms/Forms";
import { Heading1 } from "~/components/ui/Typography";
import { SocialAuthButtons } from "~/components/auth/SocialAuthButtons";
import { PasskeyIcon } from "~/components/icons/PasskeyIcon";

type Props = {
  turnstileSiteKey: string | null;
  hasFacebook: boolean;
  hasApple: boolean;
};

export default function SignupUI({
  turnstileSiteKey,
  hasFacebook,
  hasApple,
}: Props) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setConfirmError(null);

    if (password !== confirmPassword) {
      setConfirmError("Passwords do not match.");
      return;
    }

    setSubmitting(true);
    const { error } = await authClient.signUp.email(
      { name, email, password },
      { headers: { "x-captcha-response": turnstileToken } },
    );
    setSubmitting(false);

    if (error) {
      setError(error.message ?? "Something went wrong. Please try again.");
      return;
    }

    setSubmitted(true);
  }

  if (submitted) {
    return (
      <>
        <Heading1 className="mb-6">Check your email</Heading1>
        <div className="prose">
          We sent a verification link to {email}. Follow it to verify your
          account, then <Link to="/login">log in</Link>.
        </div>
      </>
    );
  }

  return (
    <>
      <AuthForm
        heading="Create an account"
        onSubmit={handleSubmit}
        submitting={submitting}
        submitLabel="Create account"
        submittingLabel="Creating account..."
      >
        <TextField
          name="name"
          label="Name"
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
        />

        <TextField
          name="email"
          label="Email"
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          errors={error ? [error] : null}
        />

        <TextField
          name="password"
          label="Password"
          type="password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />

        <TextField
          name="confirmPassword"
          label="Confirm password"
          type="password"
          required
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          errors={confirmError ? [confirmError] : null}
        />

        {turnstileSiteKey && (
          <div className="mb-6 mt-4">
            <Turnstile
              siteKey={turnstileSiteKey}
              onSuccess={setTurnstileToken}
            />
          </div>
        )}
      </AuthForm>

      <div className="prose mt-6 mb-6">
        Already have an account? <Link to="/login">Log in</Link>
      </div>

      <hr className="my-6" />

      <SocialAuthButtons
        hasFacebook={hasFacebook}
        hasApple={hasApple}
        callbackURL="/"
        actionLabel="Sign up"
      >
        <Link
          to="/signup/passkey"
          className="bg-white border-gray-400 border-2 px-4 py-2 rounded-2xl hover:bg-gray-100 hover:cursor-pointer inline-flex items-center gap-2"
        >
          <PasskeyIcon />
          Sign up with a passkey
        </Link>
      </SocialAuthButtons>
    </>
  );
}
