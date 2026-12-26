import { eventLocalSchedule } from "~/lib/events/eventTime";
import { redirect, useFetcher } from "react-router";
import { useState } from "react";
import { createServerValidate } from "@tanstack/react-form-remix";
import { readDbContext, type ReadDb } from "~/lib/db-context";
import { createCoupon, deleteCoupon } from "~/lib/events/coupons.server";
import { Button } from "~/components/ui/Button";
import { ConfirmDialog } from "~/components/ui/ConfirmDialog";
import { TextLink } from "~/components/ui/TextLink";
import { formatCents } from "~/lib/money";
import { formatEventDate } from "~/lib/dateFormat";
import { effectiveEventInfoFromEvent } from "~/lib/events/effectiveEventInfo";
import { countCouponUsage } from "~/lib/events/coupons.server";
import { formStateFromError } from "~/lib/formErrors";
import { couponFormOptions, couponFormSchema } from "./couponForm";
import { validateCouponFormValues } from "./couponValidation.server";
import { CouponForm } from "./components/CouponForm";
import { Route } from "./+types/index";
import { listSeriesOptions } from "~/lib/repositories/eventSeries.server";
import { listLatestEventsWithSeries } from "~/lib/repositories/events.server";
import { listCoupons } from "~/lib/repositories/coupons.server";

async function getScopeOptions(db: ReadDb) {
  const seriesRows = await listSeriesOptions(db);

  // Recent/upcoming events only — this list is for narrowing a coupon to
  // one specific occurrence, not a general event browser, so the long tail
  // of past materialized dates isn't worth surfacing here.
  const eventRows = await listLatestEventsWithSeries(db, 150);

  return {
    seriesOptions: seriesRows.map((s) => ({ id: s.id, label: s.name })),
    eventOptions: eventRows.map((event) => ({
      id: event.id,
      label: `${effectiveEventInfoFromEvent(event, event.series).title} — ${formatEventDate(eventLocalSchedule(event).date)}`,
    })),
  };
}

function describeScope(
  coupon: { seriesId: number | null; eventId: number | null },
  seriesOptions: { id: number; label: string }[],
  eventOptions: { id: number; label: string }[],
): string {
  if (coupon.seriesId != null) {
    return seriesOptions.find((s) => s.id === coupon.seriesId)?.label ?? "—";
  }
  if (coupon.eventId != null) {
    return eventOptions.find((e) => e.id === coupon.eventId)?.label ?? "—";
  }
  return "Any";
}

export async function loader({ context }: Route.LoaderArgs) {
  const db = context.get(readDbContext);
  const couponRows = await listCoupons(db);
  const usageByCoupon = await Promise.all(
    couponRows.map(async (c) => ({
      id: c.id,
      usage: await countCouponUsage(c.id),
    })),
  );
  const usageById = new Map(usageByCoupon.map((u) => [u.id, u.usage]));

  const { seriesOptions, eventOptions } = await getScopeOptions(db);

  return {
    coupons: couponRows.map((c) => ({
      ...c,
      usage: usageById.get(c.id) ?? 0,
    })),
    seriesOptions,
    eventOptions,
  };
}

// Cross-field/range checks (scope exclusivity, discount value ranges) need
// the fully zod-parsed value, so they run in validateCouponFormValues after
// this rather than in onServerValidate, which only sees pre-parse raw
// strings — see couponValidation.server.ts.
const serverValidateCreate = createServerValidate({
  ...couponFormOptions,
  onServerValidate: () => undefined,
});

export async function action({ request }: Route.ActionArgs) {
  const formData = await request.formData();
  const actionType = formData.get("_action") as string;

  switch (actionType) {
    case "createCoupon": {
      let parsedData;
      try {
        parsedData = couponFormSchema.parse(
          await serverValidateCreate(formData),
        );
      } catch (e) {
        return { formState: formStateFromError(e) };
      }
      const result = validateCouponFormValues(parsedData);
      if ("error" in result) {
        return { formState: { errors: [result.error], values: {} } };
      }
      const newCoupon = await createCoupon(result.data);
      return redirect(`/admin/events/coupons/${newCoupon.id}`);
    }
    case "deleteCoupon": {
      const id = Number(formData.get("id"));
      await deleteCoupon(id);
      return { ok: true };
    }
    default:
      throw new Response("Bad Request", { status: 400 });
  }
}

export default function AdminCoupons({ loaderData }: Route.ComponentProps) {
  const { coupons: couponRows, seriesOptions, eventOptions } = loaderData;
  const [deleteTarget, setDeleteTarget] = useState<{
    id: number;
    code: string;
  } | null>(null);
  const deleteFetcher = useFetcher<typeof action>();

  return (
    <div className="space-y-8">
      <h2 className="font-serif text-2xl font-bold">Coupons</h2>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-b-2 border-black text-left">
              <th className="pb-2 pr-4">Code</th>
              <th className="pb-2 pr-4">Discount</th>
              <th className="pb-2 pr-4">Scope</th>
              <th className="pb-2 pr-4">Usage</th>
              <th className="pb-2 pr-4">Status</th>
              <th className="pb-2">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {couponRows.map((coupon) => (
              <tr key={coupon.id} className="border-b border-gray-200">
                <td className="py-2 pr-4 font-mono">
                  <TextLink to={`/admin/events/coupons/${coupon.id}`}>
                    {coupon.code}
                  </TextLink>
                </td>
                <td className="py-2 pr-4">
                  {coupon.discountType === "percent"
                    ? `${coupon.discountValue}% off`
                    : `${formatCents(coupon.discountValue)} off`}
                </td>
                <td className="py-2 pr-4 text-sm text-gray-600">
                  {describeScope(coupon, seriesOptions, eventOptions)}
                </td>
                <td className="py-2 pr-4 text-sm text-gray-600">
                  {coupon.usage}
                  {coupon.maxRedemptions != null &&
                    ` / ${coupon.maxRedemptions}`}
                </td>
                <td className="py-2 pr-4 text-sm">
                  {coupon.active ? (
                    "Active"
                  ) : (
                    <span className="text-gray-400">Inactive</span>
                  )}
                </td>
                <td className="py-2">
                  <Button
                    type="button"
                    className="text-sm bg-red-600 hover:bg-red-800"
                    onClick={() =>
                      setDeleteTarget({ id: coupon.id, code: coupon.code })
                    }
                  >
                    Delete
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div>
        <h3 className="font-bold text-lg mb-4">New Coupon</h3>
        <CouponForm
          actionName="createCoupon"
          submitLabel="Create"
          initialValues={couponFormOptions.defaultValues}
          seriesOptions={seriesOptions}
          eventOptions={eventOptions}
        />
      </div>

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Delete coupon?"
        description={
          <>
            Are you sure you want to delete{" "}
            <strong>{deleteTarget?.code}</strong>? This cannot be undone.
          </>
        }
        confirmLabel="Delete"
        destructive
        onConfirm={async () => {
          await deleteFetcher.submit(
            { _action: "deleteCoupon", id: String(deleteTarget!.id) },
            { method: "post" },
          );
        }}
      />
    </div>
  );
}
