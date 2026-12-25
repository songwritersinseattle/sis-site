import { useState } from "react";
import { useFetcher } from "react-router";
import AmountSelect from "./AmountSelect";
import PaymentForm from "./PaymentForm";

type DonationFormPage = "AMOUNT_SELECT" | "PAYMENT_FORM" | "THANKS" | "ERROR";

type DonationIntentResult = { clientSecret: string } | { error: string };

export default function DonationForm({
  stripePublishableKey,
}: {
  stripePublishableKey: string | undefined;
}) {
  const fetcher = useFetcher<DonationIntentResult>();
  const [page, setPage] = useState<DonationFormPage>("AMOUNT_SELECT");
  const [amount, setAmount] = useState<number | null>(null);
  const [email, setEmail] = useState("");
  const [clientSecret, setClientSecret] = useState<string | null>(null);

  // Adjust state in response to a new fetcher result during render (rather
  // than in an effect) so we don't paint a stale page first.
  // https://react.dev/learn/you-might-not-need-an-effect#adjusting-some-state-when-a-prop-changes
  const [handledData, setHandledData] = useState(fetcher.data);
  if (fetcher.data !== handledData) {
    setHandledData(fetcher.data);
    if (fetcher.data) {
      if ("error" in fetcher.data) {
        setPage("ERROR");
      } else {
        setClientSecret(fetcher.data.clientSecret);
        setPage("PAYMENT_FORM");
      }
    }
  }

  if (!stripePublishableKey) {
    return <></>;
  }

  const submitting = fetcher.state !== "idle";

  return (
    <div className="w-100 px-4 pt-4 pb-2 shadow-2xl rounded-2xl border-1 border-neutral-300">
      {page === "AMOUNT_SELECT" && (
        <>
          <AmountSelect amount={amount} setAmount={setAmount} />

          <div className="mb-4">
            <input
              type="email"
              required
              placeholder="Email address, for your receipt"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="border-1 border-almost-black rounded-md px-2 py-1 w-full"
            />
          </div>

          <div className="flex">
            <button
              className="bg-sis-gold grow-1 rounded-md border-1 border-amber-500 disabled:opacity-40 cursor-pointer disabled:cursor-default"
              disabled={amount == null || !email || submitting}
              onClick={() => {
                fetcher.submit(
                  { amount: String(amount), email },
                  { method: "post" },
                );
              }}
            >
              {submitting ? "Loading…" : "Continue to payment »"}
            </button>
          </div>
        </>
      )}

      {page === "PAYMENT_FORM" && clientSecret && (
        <>
          <div className="flex mb-6">
            <button
              className="bg-neutral-200 grow-1 rounded-md border-1 border-neutral-400 cursor-pointer"
              onClick={() => {
                setClientSecret(null);
                setPage("AMOUNT_SELECT");
              }}
            >
              &laquo; Back to amount
            </button>
          </div>

          <PaymentForm
            clientSecret={clientSecret}
            stripePublishableKey={stripePublishableKey}
            onSubmitted={() => setPage("THANKS")}
          />
        </>
      )}

      {page === "THANKS" && (
        <div className="prose">
          <h3>Thank you</h3>

          <p>
            We appreciate your support! You should receive a donation receipt in
            your email shortly. If you don't, please reach out to us at{" "}
            <a href="mailto:info@songwritersinseattle.com">
              info@songwritersinseattle.com
            </a>
            .
          </p>
        </div>
      )}

      {page === "ERROR" && (
        <div className="prose">
          <h3 className="mt-0">Sorry, something went wrong</h3>

          <p>
            {fetcher.data && "error" in fetcher.data
              ? fetcher.data.error
              : "There was an error processing your donation. Please try again."}
          </p>

          <div className="flex">
            <button
              className="bg-neutral-200 grow-1 rounded-md border-1 border-neutral-400 cursor-pointer"
              onClick={() => setPage("AMOUNT_SELECT")}
            >
              &laquo; Try again
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
