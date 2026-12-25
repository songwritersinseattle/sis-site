import { getAbility } from "~/lib/ability.server";
import { readDbContext } from "~/lib/db-context";
import { userContext } from "~/lib/auth-context";
import { getEffectiveTierPrice } from "~/lib/events/pricing.server";
import { resolveCouponForCheckout } from "~/lib/events/coupons.server";
import { Route } from "./+types/card-setup-coupon";
import { findRequestById } from "~/lib/repositories/registrationRequests.server";
import { findEventById } from "~/lib/repositories/events.server";
import { findRegistrationById } from "~/lib/repositories/registrations.server";

/**
 * Applies (or clears) a coupon code against an in-progress card save —
 * either a priced tier's waitlist join (#156/#158) or an application to a
 * priced, approval-required tier (#171), both of which collect a card via a
 * SetupIntent now and charge off-session later (WaitlistCardSetupForm is
 * shared by both). Called from that form's submit handler *before* it
 * confirms the SetupIntent — see StripeCardForm's `beforeConfirm` prop.
 *
 * Unlike checkout-coupon.ts, there's no PaymentIntent amount to adjust here
 * — a SetupIntent just validates the card. This only validates the code and
 * stashes it on the SetupIntent's metadata; the coupon is actually consumed
 * (written onto the `registrations`/`registrationRequests` row) by the
 * `setup_intent.succeeded` webhook once Stripe confirms the card itself was
 * authorized — see coupons.server.ts's resolveCouponForCheckout doc comment
 * for why that's a deliberate, accepted race rather than an atomic
 * reservation.
 */
export async function action({ request, context }: Route.ActionArgs) {
  const db = context.get(readDbContext);
  const currentUser = context.get(userContext);
  if (!currentUser) {
    return Response.json({ error: "Not authorized" }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as {
    setupIntentId?: unknown;
    registrationId?: unknown;
    requestId?: unknown;
    couponCode?: unknown;
  } | null;
  const setupIntentId =
    typeof body?.setupIntentId === "string" ? body.setupIntentId : "";
  const couponCode =
    typeof body?.couponCode === "string" ? body.couponCode.trim() : "";
  if (!setupIntentId) {
    return Response.json({ error: "Invalid request" }, { status: 400 });
  }

  const ability = await getAbility(context);
  let eventId: number;
  let tierId: number;
  if (body?.registrationId != null) {
    const registrationId = Number(body.registrationId);
    const reg = await findRegistrationById(db, registrationId);
    if (!reg || !ability.canOne("update", "Registration", reg)) {
      return Response.json(
        { error: "Registration not found" },
        { status: 404 },
      );
    }
    if (reg.status !== "waitlisted") {
      return Response.json({
        error: "This registration is no longer waitlisted",
      });
    }
    eventId = reg.eventId;
    tierId = reg.tierId;
  } else if (body?.requestId != null) {
    const requestId = Number(body.requestId);
    const req = await findRequestById(db, requestId);
    if (!req || !ability.canOne("update", "RegistrationRequest", req)) {
      return Response.json({ error: "Application not found" }, { status: 404 });
    }
    if (req.status !== "pending") {
      return Response.json({ error: "This application is no longer pending" });
    }
    eventId = req.eventId;
    tierId = req.tierId;
  } else {
    return Response.json({ error: "Invalid request" }, { status: 400 });
  }

  const event = await findEventById(db, eventId);
  const price = await getEffectiveTierPrice(
    eventId,
    tierId,
    event?.seriesId ?? null,
    db,
  );

  const { getStripeClient } = await import("~/lib/stripe.server");
  const stripe = getStripeClient();
  const baseMetadata: Record<string, string> =
    body?.registrationId != null
      ? { registrationId: String(body.registrationId) }
      : { requestId: String(body?.requestId) };

  if (!couponCode || price === null || price <= 0) {
    // No code entered, or nothing to discount — reset to no-coupon metadata
    // (handles clearing a previously-typed code).
    await stripe.setupIntents.update(setupIntentId, { metadata: baseMetadata });
    return Response.json({ ok: true, discountAmount: null });
  }

  const result = await resolveCouponForCheckout(
    couponCode,
    { eventId, seriesId: event?.seriesId ?? null, price },
    db,
  );
  if ("error" in result) {
    return Response.json({ error: result.error });
  }

  await stripe.setupIntents.update(setupIntentId, {
    metadata: {
      ...baseMetadata,
      couponId: String(result.couponId),
      discountAmount: String(result.discountAmount),
    },
  });
  return Response.json({ ok: true, discountAmount: result.discountAmount });
}
