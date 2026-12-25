import type Stripe from "stripe";
import { env } from "~/lib/env";
import { setDonationStatusByPaymentIntent } from "~/lib/donations.server";
import {
  enqueueRsvpConfirmedNotification,
  parseCouponMetadata,
  recordSavedPaymentMethod,
  resolveAwaitingRegistration,
} from "~/lib/events/checkoutResolution.server";
import {
  recordPaymentRefund,
  setPaymentStatusByPaymentIntent,
} from "~/lib/events/payments.server";
import { getStripeClient } from "~/lib/stripe.server";
import { handleOnce, verifyEvent } from "~/lib/stripeWebhook.server";
import { Route } from "./+types/stripe-webhook";

export async function action({ request }: Route.ActionArgs) {
  const signature = request.headers.get("stripe-signature");
  if (!signature) {
    return Response.json({ error: "Missing signature" }, { status: 400 });
  }
  if (!env.STRIPE_WEBHOOK_SECRET) {
    return Response.json(
      { error: "Stripe webhooks not configured" },
      { status: 503 },
    );
  }

  const payload = await request.text();

  const event = verifyEvent(payload, signature, env.STRIPE_WEBHOOK_SECRET);
  if (!event) {
    return Response.json({ error: "Invalid signature" }, { status: 400 });
  }

  // Stripe can deliver an event more than once, and during a rotation both endpoints deliver each one
  if ((await handleOnce(event.id, () => handleEvent(event))) === "busy") {
    // The other delivery may yet fail, so ask Stripe to send this one again
    return Response.json({ error: "Already being handled" }, { status: 409 });
  }
  return Response.json({ received: true });
}

async function handleEvent(event: Stripe.Event): Promise<void> {
  switch (event.type) {
    case "payment_intent.succeeded": {
      const intent = event.data.object;
      // A donation (#129) has no registration to resolve — it's a
      // standalone PaymentIntent, tagged at creation (donations.server.ts)
      // rather than looked up, since a `donations` row is only ever created
      // for one and never shares an id space with `payments`.
      if (intent.metadata?.donation === "true") {
        await setDonationStatusByPaymentIntent(intent.id, "succeeded");
        break;
      }
      await setPaymentStatusByPaymentIntent(intent.id, "succeeded");
      await resolveAwaitingRegistration(
        intent.id,
        "confirmed",
        getStripeClient,
        parseCouponMetadata(intent.metadata),
      );
      await enqueueRsvpConfirmedNotification(intent.id);
      break;
    }

    case "payment_intent.payment_failed": {
      const intent = event.data.object;
      if (intent.metadata?.donation === "true") {
        await setDonationStatusByPaymentIntent(intent.id, "failed");
        break;
      }
      await setPaymentStatusByPaymentIntent(intent.id, "failed");
      // An off-session promotion charge (#159) that declines is
      // *deliberately* left `awaiting_payment` — reconcileWaitlist
      // already made that call synchronously, giving the attendee a
      // PROMOTION_HOLD_HOURS window to resume and finish authenticating
      // (see docs/capacity-holds-design.md). This webhook event is Stripe's
      // async notification of the exact same failure, arriving after that
      // decision was already made — without this check, it would
      // immediately re-cancel the hold it just created, exactly as if the
      // attendee's original on-session checkout attempt had failed
      // outright (the case this cancel+promote behavior exists for).
      if (intent.metadata?.promotionAttempt !== "true") {
        await resolveAwaitingRegistration(
          intent.id,
          "cancelled",
          getStripeClient,
        );
      }
      break;
    }

    case "setup_intent.succeeded": {
      // Saves the card for charging later — see recordSavedPaymentMethod.
      const setupIntent = event.data.object;
      const paymentMethodId =
        typeof setupIntent.payment_method === "string"
          ? setupIntent.payment_method
          : setupIntent.payment_method?.id;
      if (!paymentMethodId) break;

      const couponMetadata = parseCouponMetadata(setupIntent.metadata);

      const registrationId = Number(setupIntent.metadata?.registrationId);
      if (registrationId) {
        await recordSavedPaymentMethod(
          { registrationId },
          paymentMethodId,
          couponMetadata,
        );
        break;
      }

      const requestId = Number(setupIntent.metadata?.requestId);
      if (requestId) {
        await recordSavedPaymentMethod(
          { requestId },
          paymentMethodId,
          couponMetadata,
        );
      }
      break;
    }

    case "charge.refunded": {
      const charge = event.data.object;
      const paymentIntentId =
        typeof charge.payment_intent === "string"
          ? charge.payment_intent
          : charge.payment_intent?.id;
      if (paymentIntentId) {
        await recordPaymentRefund(paymentIntentId, {
          amount: charge.amount,
          amountRefunded: charge.amount_refunded,
        });
      }
      break;
    }
  }
}
