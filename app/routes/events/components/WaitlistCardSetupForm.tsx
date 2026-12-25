import { useState } from "react";
import { Button } from "~/components/ui/Button";
import {
  StripeCardForm,
  type BeforeConfirmResult,
} from "~/components/forms/StripeCardForm";

export type WaitlistCardSetupFormProps = {
  clientSecret: string;
  setupIntentId: string;
  /** Exactly one of registrationId/requestId is set — see the module comment. */
  registrationId?: number;
  requestId?: number;
  stripePublishableKey: string;
  eventId: number;
  onSubmitted: () => void;
  onCancel: () => void;
};

/**
 * A SetupIntent-mode card form — saves a card to be charged automatically
 * later instead of holding funds upfront, whether that's joining a priced
 * tier's waitlist (#156/#158, docs/capacity-holds-design.md) or applying to
 * a priced, approval-required tier (#171). The actual save is recorded by
 * the `setup_intent.succeeded` webhook, not this component.
 *
 * A coupon code entered here (~/routes/api/card-setup-coupon.ts) is applied
 * as part of the same submit that authorizes the card, mirroring
 * CheckoutForm — but since a SetupIntent carries no amount, there's nothing
 * to adjust before confirming; the code is just validated and stashed on
 * the SetupIntent's metadata, and actually consumed once
 * `setup_intent.succeeded` fires. The eventual off-session charge
 * (reconcileWaitlist/addPerformerToRoster) honors whatever was
 * authorized here without re-validating it.
 */
export function WaitlistCardSetupForm({
  clientSecret,
  setupIntentId,
  registrationId,
  requestId,
  stripePublishableKey,
  eventId,
  onSubmitted,
  onCancel,
}: WaitlistCardSetupFormProps) {
  const [couponCode, setCouponCode] = useState("");

  async function beforeConfirm(): Promise<BeforeConfirmResult> {
    const response = await fetch("/api/card-setup-coupon", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        setupIntentId,
        registrationId,
        requestId,
        couponCode,
      }),
    });
    const data = (await response.json()) as { error: string } | { ok: true };
    if ("error" in data) return { ok: false, error: data.error };
    return { ok: true };
  }

  return (
    <StripeCardForm
      clientSecret={clientSecret}
      stripePublishableKey={stripePublishableKey}
      mode="setup"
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
            {submitting ? "Saving…" : "Save card"}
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
