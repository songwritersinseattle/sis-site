/**
 * Pure coupon-discount math, dependency-free (no `~/lib/db`, no schema
 * imports): shared by `coupons.server.ts` and `waitlistReconciliation.server.ts`.
 */
export type DiscountSpec = {
  discountType: "percent" | "fixed_cents";
  discountValue: number;
};

/**
 * The cents actually discounted off `price` by `discount`, clamped to
 * [0, price] so a fixed_cents coupon larger than the price (or a rounding
 * quirk on a percent coupon) never produces a negative charge.
 */
export function computeDiscountAmount(
  price: number,
  discount: DiscountSpec,
): number {
  const rawDiscount =
    discount.discountType === "percent"
      ? Math.round((price * discount.discountValue) / 100)
      : discount.discountValue;
  return Math.max(0, Math.min(price, rawDiscount));
}
