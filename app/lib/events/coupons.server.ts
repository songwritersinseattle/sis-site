import { db, type DbOrTx, type ReadDb } from "~/lib/db";
import { coupons } from "~/lib/db/schema";
import { computeDiscountAmount } from "~/lib/events/couponMath";
import { countPendingWithCoupon } from "~/lib/repositories/registrationRequests.server";
import { countRegistrationsWithCoupon } from "~/lib/repositories/registrations.server";
import {
  findCouponByCode,
  insertCoupon,
} from "~/lib/repositories/coupons.server";
import * as couponsRepository from "~/lib/repositories/coupons.server";

export type Coupon = typeof coupons.$inferSelect;

// Re-exported so existing importers (e.g. roster.server.ts) don't need to
// know this lives in a dependency-free module — see couponMath.ts.
export { computeDiscountAmount };

/**
 * Coupon codes are matched case/whitespace-insensitively — this is the one
 * place that normalization happens, both when a code is stored (admin
 * create/edit form) and when one is looked up (checkout/apply).
 */
export function normalizeCouponCode(code: string): string {
  return code.trim().toUpperCase();
}

/**
 * Looks up a coupon by code and checks it's usable for the given
 * event/series — doesn't check the redemption limit; see
 * {@link resolveCouponForCheckout}, which adds that check.
 */
export async function findApplicableCoupon(
  code: string,
  scope: { eventId: number; seriesId: number | null },
  dbOrTx: ReadDb = db,
): Promise<{ coupon: Coupon } | { error: string }> {
  const normalized = normalizeCouponCode(code);
  if (!normalized) {
    return { error: "Enter a coupon code" };
  }

  const coupon = await findCouponByCode(dbOrTx, normalized);
  if (!coupon || !coupon.active) {
    return { error: "This coupon code isn't valid" };
  }

  const isGlobal = coupon.seriesId == null && coupon.eventId == null;
  const matchesEvent =
    coupon.eventId != null && coupon.eventId === scope.eventId;
  const matchesSeries =
    coupon.seriesId != null &&
    scope.seriesId != null &&
    coupon.seriesId === scope.seriesId;
  if (!isGlobal && !matchesEvent && !matchesSeries) {
    return { error: "This coupon code isn't valid for this event" };
  }

  return { coupon };
}

/**
 * A coupon's `maxRedemptions` is a hard *lifetime* cap, not a "currently
 * active" one: a registration or registration request that was ever
 * attached to a coupon counts toward it forever, even after that
 * registration is later cancelled or refunded. This deliberately mirrors a
 * real-world promo-code budget rather than event capacity's "cancelling
 * frees the slot" behavior.
 *
 * A `registrationRequests` row only counts while still `pending` — once
 * accepted, its usage is already counted via the `registrations` row
 * `addPerformerToRoster` creates (which copies `couponId` over), and a
 * rejected/withdrawn request never actually redeemed the coupon.
 */
export async function countCouponUsage(
  couponId: number,
  dbOrTx: ReadDb = db,
): Promise<number> {
  const [registrationCount, pendingRequestCount] = await Promise.all([
    countRegistrationsWithCoupon(dbOrTx, couponId),
    countPendingWithCoupon(dbOrTx, couponId),
  ]);
  return registrationCount + pendingRequestCount;
}

/**
 * Validates a coupon code and, if it's still within its redemption limit,
 * computes the discounted amount to charge.
 *
 * This is a *pre-check*, not the moment a coupon is actually consumed —
 * unlike an earlier version of this feature, a coupon's redemption slot
 * (what `countCouponUsage` counts) is only written onto a `registrations`/
 * `registrationRequests` row once Stripe has actually authorized payment:
 * `payment_intent.succeeded` for an on-session charge, or
 * `setup_intent.succeeded` for the save-a-card-now/charge-later waitlist and
 * approval flows (see `app/routes/api/stripe-webhook.ts`). That means this
 * check is best-effort against a narrow race (two people redeeming the last
 * slot of a `maxRedemptions` coupon in the same instant could both pass it
 * and both go on to authorize) — accepted the same way this codebase
 * already accepts an analogous capacity-vs-charge race in
 * `roster.server.ts`. Called from the `/api/checkout-coupon` and
 * `/api/card-setup-coupon` routes, not inside a DB transaction.
 */
export async function resolveCouponForCheckout(
  code: string,
  ctx: { eventId: number; seriesId: number | null; price: number },
  dbOrTx: ReadDb,
): Promise<
  | { ok: true; couponId: number; discountAmount: number; finalAmount: number }
  | { error: string }
> {
  const found = await findApplicableCoupon(
    code,
    { eventId: ctx.eventId, seriesId: ctx.seriesId },
    dbOrTx,
  );
  if ("error" in found) return found;
  const { coupon } = found;

  if (coupon.maxRedemptions != null) {
    const usage = await countCouponUsage(coupon.id, dbOrTx);
    if (usage >= coupon.maxRedemptions) {
      return { error: "This coupon code has already been fully redeemed" };
    }
  }

  const discountAmount = computeDiscountAmount(ctx.price, coupon);
  return {
    ok: true,
    couponId: coupon.id,
    discountAmount,
    finalAmount: ctx.price - discountAmount,
  };
}

export async function createCoupon(
  values: typeof coupons.$inferInsert,
  dbOrTx: DbOrTx = db,
): Promise<{ id: number }> {
  const coupon = await insertCoupon(dbOrTx, values);
  return coupon;
}

export async function updateCoupon(
  couponId: number,
  values: Partial<typeof coupons.$inferInsert>,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await couponsRepository.updateCoupon(dbOrTx, couponId, values);
}

export async function deleteCoupon(
  couponId: number,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await couponsRepository.deleteCoupon(dbOrTx, couponId);
}
