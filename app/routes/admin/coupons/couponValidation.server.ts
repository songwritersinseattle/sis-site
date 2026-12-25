import type z from "zod";
import { normalizeCouponCode } from "~/lib/events/coupons.server";
import type { couponFormSchema } from "./couponForm";

export type ParsedCouponFields = {
  code: string;
  discountType: "percent" | "fixed_cents";
  discountValue: number;
  seriesId: number | null;
  eventId: number | null;
  maxRedemptions: number | null;
  active: boolean;
};

/**
 * Shared by the create (index.tsx) and edit (show.tsx) actions — validation
 * that can't be expressed in couponFormSchema's field-level types alone
 * (cross-field scope exclusivity, discount value ranges per type).
 */
export function validateCouponFormValues(
  value: z.infer<typeof couponFormSchema>,
): { data: ParsedCouponFields } | { error: string } {
  const code = normalizeCouponCode(value.code);
  if (!code) return { error: "Code is required" };

  if (value.seriesId && value.eventId) {
    return {
      error: "A coupon can be limited to a series or an event, not both",
    };
  }
  const seriesId = value.seriesId ? Number(value.seriesId) : null;
  const eventId = value.eventId ? Number(value.eventId) : null;

  if (value.discountValue === null || value.discountValue <= 0) {
    return { error: "Discount value is required" };
  }
  if (value.discountType === "percent" && value.discountValue > 100) {
    return { error: "A percent discount can't exceed 100" };
  }

  if (value.maxRedemptions !== null && value.maxRedemptions <= 0) {
    return { error: "Max redemptions must be at least 1, or left blank" };
  }

  return {
    data: {
      code,
      discountType: value.discountType,
      discountValue: value.discountValue,
      seriesId,
      eventId,
      maxRedemptions: value.maxRedemptions,
      active: value.active === "true",
    },
  };
}
