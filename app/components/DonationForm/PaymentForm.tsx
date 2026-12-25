import { StripeCardForm } from "~/components/forms/StripeCardForm";

export type PaymentFormProps = {
  clientSecret: string;
  stripePublishableKey: string;
  onSubmitted: () => void;
};

export default function PaymentForm({
  clientSecret,
  stripePublishableKey,
  onSubmitted,
}: PaymentFormProps) {
  return (
    <StripeCardForm
      clientSecret={clientSecret}
      stripePublishableKey={stripePublishableKey}
      mode="payment"
      returnPath="/donations"
      onSubmitted={onSubmitted}
    >
      {({ submitting, disabled }) => (
        <div className="flex">
          <button
            type="submit"
            className="bg-sis-gold grow-1 rounded-md border-1 border-amber-500 disabled:opacity-40 cursor-pointer disabled:cursor-default"
            disabled={submitting || disabled}
          >
            {submitting ? "Processing…" : "Donate"}
          </button>
        </div>
      )}
    </StripeCardForm>
  );
}
