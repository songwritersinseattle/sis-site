import type { ReactNode } from "react";
import { Heading1 } from "~/components/ui/Typography";
import {
  ClientSubmitButton,
  ClientSubmitForm,
} from "~/components/forms/ClientSubmit";

type AuthFormProps = {
  heading: ReactNode;
  /** Rendered between the heading and the form (e.g. explanatory copy). */
  description?: ReactNode;
  onSubmit: (e: React.FormEvent) => void;
  submitting: boolean;
  submitLabel: string;
  submittingLabel: string;
  /**
   * Optional page-level error message, rendered above the submit button.
   * Each of this scaffold's current callers attaches its `authClient` error
   * to a specific field's own `errors` prop instead (unchanged from before
   * this scaffold existed) — this slot is here for any future form that
   * needs a general, non-field-specific error instead.
   */
  error?: string | null;
  children: ReactNode;
};

/**
 * Shared scaffold for the four single-route auth forms (login, signup,
 * forgot-password, reset-password), which otherwise quadruplicated the
 * heading markup, gold submit-button classes, and submitting/idle label
 * switch. These forms submit to the better-auth client SDK rather than a
 * route action, so they legitimately use a client `onSubmit` handler
 * instead of `<Form method="post">` — see agent-docs/forms.md.
 */
export function AuthForm({
  heading,
  description,
  onSubmit,
  submitting,
  submitLabel,
  submittingLabel,
  error,
  children,
}: AuthFormProps) {
  return (
    <>
      <Heading1 className="mb-6">{heading}</Heading1>

      {description}

      <ClientSubmitForm onSubmit={onSubmit}>
        {children}

        {error && <p className="text-red-600 text-sm mb-4">{error}</p>}

        <ClientSubmitButton variant="gold" disabled={submitting}>
          {submitting ? submittingLabel : submitLabel}
        </ClientSubmitButton>
      </ClientSubmitForm>
    </>
  );
}
