import { redirect } from "react-router";
import { getAbility } from "~/lib/ability.server";
import { getReceiptUrlForPayment } from "~/lib/events/payments.server";
import { Route } from "./+types/receipt";

// Resource route (no UI) — redirects to the Stripe-hosted receipt for one
// of the current member's own payments (#128) rather than rendering one
// ourselves.
export async function loader({ params, context }: Route.LoaderArgs) {
  const paymentId = Number(params.paymentId);
  const receiptUrl = await getReceiptUrlForPayment(
    paymentId,
    await getAbility(context),
  );
  if (!receiptUrl) {
    throw new Response("Receipt not available", { status: 404 });
  }
  return redirect(receiptUrl);
}
