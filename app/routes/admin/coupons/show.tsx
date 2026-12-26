import { eventLocalSchedule } from "~/lib/events/eventTime";
import { createServerValidate } from "@tanstack/react-form-remix";
import { readDbContext } from "~/lib/db-context";
import { Breadcrumbs } from "~/components/ui/Breadcrumbs";
import { formatEventDate } from "~/lib/dateFormat";
import { effectiveEventInfoFromEvent } from "~/lib/events/effectiveEventInfo";
import { countCouponUsage, updateCoupon } from "~/lib/events/coupons.server";
import { formStateFromError } from "~/lib/formErrors";
import { couponFormOptions, couponFormSchema } from "./couponForm";
import { validateCouponFormValues } from "./couponValidation.server";
import { CouponForm } from "./components/CouponForm";
import { Route } from "./+types/show";
import { listSeriesOptions } from "~/lib/repositories/eventSeries.server";
import { listLatestEventsWithSeries } from "~/lib/repositories/events.server";
import { findCouponById } from "~/lib/repositories/coupons.server";

export async function loader({ params, context }: Route.LoaderArgs) {
  const db = context.get(readDbContext);
  const couponId = Number(params.couponId);
  if (isNaN(couponId)) throw new Response("Not Found", { status: 404 });

  const coupon = await findCouponById(db, couponId);
  if (!coupon) throw new Response("Not Found", { status: 404 });

  const usage = await countCouponUsage(couponId);

  const seriesRows = await listSeriesOptions(db);

  const eventRows = await listLatestEventsWithSeries(db, 150);

  return {
    coupon,
    usage,
    seriesOptions: seriesRows.map((s) => ({ id: s.id, label: s.name })),
    eventOptions: eventRows.map((event) => ({
      id: event.id,
      label: `${effectiveEventInfoFromEvent(event, event.series).title} — ${formatEventDate(eventLocalSchedule(event).date)}`,
    })),
  };
}

// See index.tsx's serverValidateCreate comment — the real validation runs
// post-parse in validateCouponFormValues.
const serverValidateUpdate = createServerValidate({
  ...couponFormOptions,
  onServerValidate: () => undefined,
});

export async function action({ request, params }: Route.ActionArgs) {
  const couponId = Number(params.couponId);
  if (isNaN(couponId)) throw new Response("Not Found", { status: 404 });

  const formData = await request.formData();
  const actionType = formData.get("_action") as string;

  switch (actionType) {
    case "updateCoupon": {
      let parsedData;
      try {
        parsedData = couponFormSchema.parse(
          await serverValidateUpdate(formData),
        );
      } catch (e) {
        return { formState: formStateFromError(e) };
      }
      const result = validateCouponFormValues(parsedData);
      if ("error" in result) {
        return { formState: { errors: [result.error], values: {} } };
      }
      await updateCoupon(couponId, result.data);
      return { ok: true };
    }
    default:
      throw new Response("Bad Request", { status: 400 });
  }
}

export default function AdminCouponShow({ loaderData }: Route.ComponentProps) {
  const { coupon, usage, seriesOptions, eventOptions } = loaderData;

  return (
    <div className="space-y-8">
      <Breadcrumbs
        items={[
          { label: "Admin", to: "/admin" },
          { label: "Coupons", to: "/admin/events/coupons" },
          { label: coupon.code },
        ]}
      />

      <div>
        <h2 className="font-serif text-2xl font-bold font-mono">
          {coupon.code}
        </h2>
        <p className="text-sm text-gray-500 mt-1">
          Used {usage}
          {coupon.maxRedemptions != null && ` of ${coupon.maxRedemptions}`}{" "}
          times
        </p>
      </div>

      <CouponForm
        actionName="updateCoupon"
        submitLabel="Save"
        initialValues={{
          code: coupon.code,
          discountType: coupon.discountType,
          discountValue: coupon.discountValue,
          seriesId: coupon.seriesId != null ? String(coupon.seriesId) : "",
          eventId: coupon.eventId != null ? String(coupon.eventId) : "",
          maxRedemptions: coupon.maxRedemptions,
          active: coupon.active ? "true" : "false",
        }}
        seriesOptions={seriesOptions}
        eventOptions={eventOptions}
      />
    </div>
  );
}
