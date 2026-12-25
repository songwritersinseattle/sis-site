import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { authClient } from "~/lib/auth-client";
import { AuthForm } from "~/components/auth/AuthForm";
import { TextField } from "~/components/forms/Forms";
import { Heading1 } from "~/components/ui/Typography";

export default function ResetPasswordUI() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;

    setError(null);
    setConfirmError(null);

    if (newPassword !== confirmPassword) {
      setConfirmError("Passwords do not match.");
      return;
    }

    setSubmitting(true);
    const { error } = await authClient.resetPassword({ newPassword, token });
    setSubmitting(false);

    if (error) {
      setError(error.message ?? "Something went wrong. Please try again.");
      return;
    }

    navigate("/login");
  }

  if (!token) {
    return (
      <>
        <Heading1 className="mb-6">Invalid reset link</Heading1>
        <div className="prose">
          This password reset link is invalid or has expired. You can{" "}
          <Link to="/forgot-password">request a new one</Link>.
        </div>
      </>
    );
  }

  return (
    <AuthForm
      heading="Choose a new password"
      onSubmit={handleSubmit}
      submitting={submitting}
      submitLabel="Reset password"
      submittingLabel="Saving..."
    >
      <TextField
        name="newPassword"
        label="New password"
        type="password"
        required
        value={newPassword}
        onChange={(e) => setNewPassword(e.target.value)}
        errors={error ? [error] : null}
      />

      <TextField
        name="confirmPassword"
        label="Confirm new password"
        type="password"
        required
        value={confirmPassword}
        onChange={(e) => setConfirmPassword(e.target.value)}
        errors={confirmError ? [confirmError] : null}
      />
    </AuthForm>
  );
}
