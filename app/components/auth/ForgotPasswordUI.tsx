import { useState } from "react";
import { Link } from "react-router";
import { authClient } from "~/lib/auth-client";
import { AuthForm } from "~/components/auth/AuthForm";
import { TextField } from "~/components/forms/Forms";
import { Heading1 } from "~/components/ui/Typography";

export default function ForgotPasswordUI() {
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    await authClient.requestPasswordReset({
      email,
      redirectTo: "/reset-password",
    });
    setSubmitting(false);
    setSubmitted(true);
  }

  if (submitted) {
    return (
      <>
        <Heading1 className="mb-6">Check your email</Heading1>
        <div className="prose">
          If an account exists for {email}, we sent a link to reset your
          password.
        </div>
      </>
    );
  }

  return (
    <>
      <AuthForm
        heading="Reset your password"
        description={
          <div className="prose mb-6">
            Enter your email address and we&rsquo;ll send you a link to reset
            your password.
          </div>
        }
        onSubmit={handleSubmit}
        submitting={submitting}
        submitLabel="Send reset link"
        submittingLabel="Sending..."
      >
        <TextField
          name="email"
          label="Email"
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </AuthForm>

      <div className="prose mt-6">
        <Link to="/login">Back to log in</Link>
      </div>
    </>
  );
}
