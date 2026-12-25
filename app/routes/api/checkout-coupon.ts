import { readDbContext } from "~/lib/db-context";
import { userContext } from "~/lib/auth-context";
import { getAbility } from "~/lib/ability.server";
import { getEffectiveTierPrice } from "~/lib/events/pricing.server";
import { resolveCouponForCheckout } from "~/lib/events/coupons.server";
import {
  confirmFreeCheckout,
  setPaymentAmount,
} from "~/lib/events/payments.server";
import { notifyRsvpConfirmed } from "~/lib/events/rsvpNotifications.server";
import { Route } from "./+types/checkout-coupon";
import { findEventById } from "~/lib/repositories/events.server";
import { findRegistrationById } from "~/lib/repositories/registrations.server";
import { findNewestPaymentOfRegistration } from "~/lib/repositories/payments.server";

/**
 * Applies (or clears) a coupon code against an in-progress on-session
 * checkout, called from CheckoutForm's submit handler *before* it confirms
 * the PaymentIntent with Stripe — see StripeCardForm's `beforeConfirm`
 * prop. This is only a pre-check (see coupons.server.ts's
 * resolveCouponForCheckout doc comment) — actually consuming the coupon's
 * redemption slot happens later, in the `payment_intent.succeeded` webhook,
 * once Stripe has actually authorized the (possibly discounted) charge.
 *
 * A discount that brings the amount to $0 has nothing left for Stripe to
 * authorize, so this cancels the PaymentIntent outright and confirms the
 * registration directly — the one case where this endpoint itself is the
 * "authorization succeeded" moment, since there's no payment step left for
 * the client to run.
 */
export async function action({ request, context }: Route.ActionArgs) {
  const db = context.get(readDbContext);
  const currentUser = context.get(userContext);
  if (!currentUser) {
    return Response.json({ error: "Not authorized" }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as {
    registrationId?: unknown;
    couponCode?: unknown;
  } | null;
  const registrationId = Number(body?.registrationId);
  const couponCode =
    typeof body?.couponCode === "string" ? body.couponCode.trim() : "";
  if (!Number.isFinite(registrationId)) {
    return Response.json({ error: "Invalid request" }, { status: 400 });
  }

  const registration = await findRegistrationById(db, registrationId);
  const ability = await getAbility(context);
  if (
    !registration ||
    !ability.canOne("update", "Registration", registration)
  ) {
    return Response.json({ error: "Registration not found" }, { status: 404 });
  }
  if (registration.status !== "awaiting_payment") {
    return Response.json({
      error: "This registration isn't awaiting payment",
    });
  }

  const payment = await findNewestPaymentOfRegistration(db, registrationId);
  if (
    !payment ||
    payment.status !== "pending" ||
    !payment.stripePaymentIntentId
  ) {
    return Response.json({
      error: "No pending payment found for this registration",
    });
  }

  const event = await findEventById(db, registration.eventId);
  const price = await getEffectiveTierPrice(
    registration.eventId,
    registration.tierId,
    event?.seriesId ?? null,
    db,
  );
  if (price === null || price <= 0) {
    // A payments row only ever exists for a priced tier — fail loud rather
    // than silently no-op'ing on a state that shouldn't be reachable.
    throw new Error(
      `Registration ${registrationId} has a pending payment but no longer resolves to a priced tier`,
    );
  }

  const { getStripeClient } = await import("~/lib/stripe.server");
  const stripe = getStripeClient();
  const baseMetadata = {
    registrationId: String(registrationId),
    eventId: String(registration.eventId),
    tierId: String(registration.tierId),
  };

  if (!couponCode) {
    // Clearing a previously-applied code — reset back to full price.
    await stripe.paymentIntents.update(payment.stripePaymentIntentId, {
      amount: price,
      metadata: baseMetadata,
    });
    await setPaymentAmount(payment.id, price);
    return Response.json({
      ok: true,
      needsPayment: true,
      amount: price,
      discountAmount: null,
    });
  }

  const result = await resolveCouponForCheckout(
    couponCode,
    { eventId: registration.eventId, seriesId: event?.seriesId ?? null, price },
    db,
  );
  if ("error" in result) {
    return Response.json({ error: result.error });
  }
  const { couponId, discountAmount, finalAmount } = result;

  if (finalAmount > 0) {
    await stripe.paymentIntents.update(payment.stripePaymentIntentId, {
      amount: finalAmount,
      metadata: {
        ...baseMetadata,
        couponId: String(couponId),
        discountAmount: String(discountAmount),
      },
    });
    await setPaymentAmount(payment.id, finalAmount);
    return Response.json({
      ok: true,
      needsPayment: true,
      amount: finalAmount,
      discountAmount,
    });
  }

  // A 100%-off coupon: nothing left to authorize, so there's no PaymentIntent
  // for the client to confirm — cancel it and confirm the registration here.
  await stripe.paymentIntents.cancel(payment.stripePaymentIntentId);

  const confirmed = await confirmFreeCheckout(payment.id, registrationId, {
    couponId,
    discountAmount,
  });

  if (confirmed) {
    await notifyRsvpConfirmed(registration.eventId, currentUser.id);
  }

  return Response.json({ ok: true, needsPayment: false });
}
