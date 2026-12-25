import { useState } from "react";
import { Button } from "~/components/ui/Button";
import {
  StripeCardForm,
  type BeforeConfirmResult,
} from "~/components/forms/StripeCardForm";

export type CheckoutFormProps = {
  clientSecret: string;
  registrationId: number;
  stripePublishableKey: string;
  eventId: number;
  onSubmitted: () => void;
  onCancel: () => void;
};

/**
 * Applies a coupon code (~/routes/api/checkout-coupon.ts) as part of the
 * same submit that authorizes payment, rather than a separate step before
 * this form even renders — see that route's doc comment for why the coupon
 * is only actually consumed later, once Stripe confirms the (possibly
 * discounted) charge. A 100%-off code needs no card at all: the endpoint
 * cancels the PaymentIntent and confirms the registration itself, signaled
 * back here as `needsPayment: false`.
 */
export function CheckoutForm({
  clientSecret,
  registrationId,
  stripePublishableKey,
  eventId,
  onSubmitted,
  onCancel,
}: CheckoutFormProps) {
  const [couponCode, setCouponCode] = useState("");

  async function beforeConfirm(): Promise<BeforeConfirmResult> {
    const response = await fetch("/api/checkout-coupon", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ registrationId, couponCode }),
    });
    const data = (await response.json()) as
      { error: string } | { ok: true; needsPayment: boolean };
    if ("error" in data) return { ok: false, error: data.error };
    return { ok: true, skipConfirm: !data.needsPayment };
  }

  return (
    <StripeCardForm
      clientSecret={clientSecret}
      stripePublishableKey={stripePublishableKey}
      mode="payment"
      returnPath={`/events/${eventId}`}
      onSubmitted={onSubmitted}
      beforeConfirm={beforeConfirm}
      extraFields={
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-gray-600">Coupon code (optional)</span>
          <input
            type="text"
            value={couponCode}
            onChange={(e) => setCouponCode(e.target.value)}
            className="border-2 border-gray-300 rounded px-2 py-1 max-w-xs"
          />
        </label>
      }
    >
      {({ submitting, disabled }) => (
        <div className="flex gap-3">
          <Button type="submit" disabled={submitting || disabled}>
            {submitting ? "Processing…" : "Pay"}
          </Button>
          <Button
            type="button"
            onClick={onCancel}
            className="bg-gray-500 hover:bg-gray-400 rounded-full px-8 py-3"
          >
            Cancel
          </Button>
        </div>
      )}
    </StripeCardForm>
  );
}
