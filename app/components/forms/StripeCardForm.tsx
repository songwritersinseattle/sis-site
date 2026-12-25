import { useState } from "react";
import {
  Elements,
  PaymentElement,
  useElements,
  useStripe,
} from "@stripe/react-stripe-js";
import { getStripePromise } from "~/lib/stripeClient";

// Stripe Elements owns this card field directly — not a Zod/Drizzle-backed
// form (per agent-docs/forms.md's documented exception for the auth forms),
// so this is a plain client component, not useAppForm/createServerValidate.

export type StripeCardFormRenderProps = {
  submitting: boolean;
  /** True until Stripe.js has loaded — mirrors the `!stripe` check callers used directly. */
  disabled: boolean;
};

export type BeforeConfirmResult =
  { ok: true; skipConfirm?: boolean } | { ok: false; error: string };

type InnerFormProps = {
  mode: "payment" | "setup";
  /** Appended to `window.location.origin` for Stripe's redirect-based flows. */
  returnPath: string;
  onSubmitted: () => void;
  /**
   * Runs before Stripe confirmation, e.g. to apply a coupon code entered
   * alongside the card fields (~/routes/api/checkout-coupon.ts,
   * ~/routes/api/card-setup-coupon.ts) — an `{ ok: false }` shows its
   * `error` here instead of confirming anything; `{ ok: true, skipConfirm:
   * true }` skips `elements.submit()`/confirm entirely and goes straight to
   * `onSubmitted()`, for a coupon that discounted a PaymentIntent to $0 and
   * was already cancelled server-side (nothing left to authorize).
   */
  beforeConfirm?: () => Promise<BeforeConfirmResult>;
  /** Rendered above the Payment Element — e.g. a coupon-code input. */
  extraFields?: React.ReactNode;
  children: (state: StripeCardFormRenderProps) => React.ReactNode;
};

function InnerForm({
  mode,
  returnPath,
  onSubmitted,
  beforeConfirm,
  extraFields,
  children,
}: InnerFormProps) {
  const stripe = useStripe();
  const elements = useElements();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!stripe || !elements) return;
    setSubmitting(true);
    setError(null);

    if (beforeConfirm) {
      const result = await beforeConfirm();
      if (!result.ok) {
        setError(result.error);
        setSubmitting(false);
        return;
      }
      if (result.skipConfirm) {
        onSubmitted();
        return;
      }
    }

    const { error: submitError } = await elements.submit();
    if (submitError) {
      setError(submitError.message ?? "Something went wrong");
      setSubmitting(false);
      return;
    }

    const confirm =
      mode === "payment" ? stripe.confirmPayment : stripe.confirmSetup;
    const { error: confirmError } = await confirm({
      elements,
      confirmParams: {
        return_url: `${window.location.origin}${returnPath}`,
      },
      redirect: "if_required",
    });

    if (confirmError) {
      setError(
        confirmError.message ??
          (mode === "payment"
            ? "Payment failed — please try again"
            : "Could not save card — please try again"),
      );
      setSubmitting(false);
      return;
    }

    onSubmitted();
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {extraFields}
      <PaymentElement />
      <p className="text-sm text-gray-600">
        Your card details are handled securely by Stripe and are never stored on
        our servers.
      </p>
      {error && <p className="text-red-600 text-sm">{error}</p>}
      {children({ submitting, disabled: !stripe })}
    </form>
  );
}

export type StripeCardFormProps = {
  clientSecret: string;
  stripePublishableKey: string;
  /** "payment" confirms a PaymentIntent (charges now); "setup" confirms a SetupIntent (saves a card for later). */
  mode: "payment" | "setup";
  returnPath: string;
  onSubmitted: () => void;
  beforeConfirm?: () => Promise<BeforeConfirmResult>;
  extraFields?: React.ReactNode;
  children: (state: StripeCardFormRenderProps) => React.ReactNode;
};

/**
 * Shared Stripe Elements card-collection form. CheckoutForm (payment),
 * WaitlistCardSetupForm (setup), and DonationForm/PaymentForm all needed
 * identical Elements wrapping, submit-with-error-handling, and card-storage
 * reassurance copy — only the confirm mode, return path, and action buttons
 * differ per caller, so those stay owned by the caller via `children`.
 * `beforeConfirm`/`extraFields` are used by CheckoutForm/
 * WaitlistCardSetupForm's coupon-code field only — every other caller
 * leaves them unset with no behavior change.
 */
export function StripeCardForm({
  clientSecret,
  stripePublishableKey,
  mode,
  returnPath,
  onSubmitted,
  beforeConfirm,
  extraFields,
  children,
}: StripeCardFormProps) {
  return (
    <Elements
      stripe={getStripePromise(stripePublishableKey)}
      options={{ clientSecret }}
    >
      <InnerForm
        mode={mode}
        returnPath={returnPath}
        onSubmitted={onSubmitted}
        beforeConfirm={beforeConfirm}
        extraFields={extraFields}
      >
        {children}
      </InnerForm>
    </Elements>
  );
}
