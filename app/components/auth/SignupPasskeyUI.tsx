import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { Turnstile } from "@marsidev/react-turnstile";
import { authClient } from "~/lib/auth-client";
import { refreshCachedCurrentUser } from "~/lib/client-user-api";
import { AuthForm } from "~/components/auth/AuthForm";
import { TextField } from "~/components/forms/Forms";

type Props = {
  turnstileSiteKey: string | null;
};

export default function SignupPasskeyUI({ turnstileSiteKey }: Props) {
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    const { error } = await authClient.passkey.addPasskey({
      context: JSON.stringify({ name, email, turnstileToken }),
      createSession: true,
    });
    setSubmitting(false);

    if (error) {
      setError(error.message ?? "Something went wrong. Please try again.");
      return;
    }

    await refreshCachedCurrentUser();
    navigate("/");
  }

  return (
    <>
      <AuthForm
        heading="Sign up with a passkey"
        description={
          <p className="prose mb-6">
            Use Face ID, Touch ID, a security key, or your device&rsquo;s screen
            lock instead of a password.
          </p>
        }
        onSubmit={handleSubmit}
        submitting={submitting}
        submitLabel="Continue"
        submittingLabel="Setting up your passkey..."
        error={error}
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

      <div className="prose mt-6">
        Prefer a password? <Link to="/signup">Create an account</Link>
      </div>
    </>
  );
}
