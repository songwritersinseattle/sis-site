import { formOptions } from "@tanstack/react-form";
import { createInsertSchema } from "drizzle-zod";
import z from "zod";
import { coupons } from "~/lib/db/schema";
import { numberOrNullCodec } from "~/lib/zod-utils";

/**
 * seriesId/eventId stay plain strings ("" = global/unset), matching how
 * admin/events/index.tsx's categoryId picker works — a <select> field binds
 * cleanly to a string value, unlike numberOrNullCodec's number|null (see
 * form-contexts.tsx's BoundSelectInput, which has no numeric coercion).
 * Parsed to an id or null server-side instead.
 */
export const couponFormSchema = createInsertSchema(coupons, {
  discountType: z.enum(["percent", "fixed_cents"]),
  discountValue: numberOrNullCodec,
  seriesId: z.string().default(""),
  eventId: z.string().default(""),
  maxRedemptions: numberOrNullCodec,
  active: z.enum(["true", "false"]),
}).pick({
  code: true,
  discountType: true,
  discountValue: true,
  seriesId: true,
  eventId: true,
  maxRedemptions: true,
  active: true,
});

export const couponFormOptions = formOptions({
  defaultValues: {
    code: "",
    discountType: "percent",
    discountValue: null,
    seriesId: "",
    eventId: "",
    maxRedemptions: null,
    active: "true",
  } as z.infer<typeof couponFormSchema>,
});
