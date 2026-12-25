import { formOptions } from "@tanstack/react-form";
import { createInsertSchema } from "drizzle-zod";
import z from "zod";
import { BANNER_AUDIENCES, BANNER_VARIANTS, banners } from "~/lib/db/schema";
import { numberOrNullCodec, stringOrNullCodec } from "~/lib/zod-utils";

/**
 * startsAt/endsAt stay plain strings from a datetime-local input
 * ("YYYY-MM-DDTHH:MM", "" = unset) — they're Pacific wall-clock times with no
 * zone on the string, resolved to instants server-side in
 * bannerValidation.server.ts. sortOrder blank means "after the others".
 */
export const bannerFormSchema = createInsertSchema(banners, {
  title: stringOrNullCodec,
  body: z.string(),
  variant: z.enum(BANNER_VARIANTS),
  audience: z.enum(BANNER_AUDIENCES),
  startsAt: stringOrNullCodec,
  endsAt: stringOrNullCodec,
  sortOrder: numberOrNullCodec,
}).pick({
  title: true,
  body: true,
  variant: true,
  audience: true,
  dismissible: true,
  active: true,
  startsAt: true,
  endsAt: true,
  sortOrder: true,
});

export const bannerFormOptions = formOptions({
  defaultValues: {
    title: null,
    body: "",
    variant: "info",
    audience: "members",
    dismissible: true,
    active: true,
    startsAt: null,
    endsAt: null,
    sortOrder: null,
  } as z.infer<typeof bannerFormSchema>,
});

export const BANNER_FORM_BOOLEANS = ["dismissible", "active"];
