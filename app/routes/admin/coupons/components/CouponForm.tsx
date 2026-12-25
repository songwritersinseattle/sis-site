import { useFetcher } from "react-router";
import { mergeForm, useStore } from "@tanstack/react-form";
import { useTransform } from "@tanstack/react-form-remix";
import type z from "zod";
import { Box } from "~/components/ui/Box";
import { FormStateProp, useAppForm } from "~/lib/form-contexts";
import { couponFormOptions, couponFormSchema } from "../couponForm";

type ScopeOption = { id: number; label: string };

type Props = {
  actionName: "createCoupon" | "updateCoupon";
  submitLabel: string;
  initialValues: z.infer<typeof couponFormSchema>;
  seriesOptions: ScopeOption[];
  eventOptions: ScopeOption[];
  extraFields?: Record<string, string>;
};

/**
 * Submits via its own fetcher rather than the page's normal navigation, so
 * a server-side validation error (e.g. the scope-exclusivity or
 * discount-range checks in couponValidation.server.ts) is read back from
 * that same fetcher's `.data.formState` — not threaded in as a prop from
 * the page's `useActionData()`, which a fetcher submission never populates.
 * Both the createCoupon and updateCoupon actions return errors under that
 * same `formState` key so this one component can serve both.
 */
export function CouponForm({
  actionName,
  submitLabel,
  initialValues,
  seriesOptions,
  eventOptions,
  extraFields = {},
}: Props) {
  const fetcher = useFetcher<{
    formState?: FormStateProp<typeof couponFormOptions>;
  }>();

  const form = useAppForm({
    ...couponFormOptions,
    transform: useTransform(
      (baseForm) =>
        mergeForm(
          baseForm,
          fetcher.data?.formState ?? { values: initialValues },
        ),
      [fetcher.data, initialValues],
    ),
    onSubmit: ({ value }) =>
      fetcher.submit(
        {
          ...couponFormSchema.encode(value),
          _action: actionName,
          ...extraFields,
        },
        { method: "post" },
      ),
  });

  const formErrors = useStore(form.store, (s) => s.errors);

  return (
    <Box>
      <form.AppForm>
        <form.Form className="space-y-4" noValidate>
          <form.AppField
            name="code"
            validators={{
              onSubmit: ({ value }) =>
                !value.trim() ? "Code is required" : undefined,
            }}
            children={(field) => (
              <field.TextField
                label="Code"
                required
                helpText="Case-insensitive — SPRING10 and spring10 are the same code."
              />
            )}
          />

          <div className="flex gap-3">
            <div className="w-48">
              <form.AppField
                name="discountType"
                children={(field) => (
                  <field.SelectField
                    label="Discount type"
                    options={[
                      { value: "percent", label: "Percent off" },
                      { value: "fixed_cents", label: "Fixed amount off" },
                    ]}
                  />
                )}
              />
            </div>
            <div className="flex-1">
              <form.AppField
                name="discountValue"
                validators={{
                  onSubmit: ({ value }) =>
                    value === null || value <= 0
                      ? "Discount value is required"
                      : undefined,
                }}
                children={(field) => (
                  <field.TextField
                    label="Discount value"
                    type="number"
                    min={1}
                    required
                    helpText="Percent: 1-100. Fixed amount: cents (500 = $5.00)."
                  />
                )}
              />
            </div>
          </div>

          <form.AppField
            name="seriesId"
            children={(field) => (
              <field.SelectField
                label="Limit to series"
                helpText="Leave as 'Any' for a coupon usable on any event, or narrow to one series or one specific event below (not both)."
                options={[
                  { value: "", label: "Any series" },
                  ...seriesOptions.map((s) => ({
                    value: String(s.id),
                    label: s.label,
                  })),
                ]}
              />
            )}
          />

          <form.AppField
            name="eventId"
            children={(field) => (
              <field.SelectField
                label="Limit to a specific event"
                options={[
                  { value: "", label: "Any event" },
                  ...eventOptions.map((e) => ({
                    value: String(e.id),
                    label: e.label,
                  })),
                ]}
              />
            )}
          />

          <form.AppField
            name="maxRedemptions"
            children={(field) => (
              <field.TextField
                label="Max redemptions"
                type="number"
                min={1}
                helpText="Leave blank for unlimited. A hard lifetime cap — once reached, cancelled/refunded uses don't free up a slot."
              />
            )}
          />

          <form.AppField
            name="active"
            children={(field) => (
              <field.SelectField
                label="Status"
                options={[
                  { value: "true", label: "Active" },
                  { value: "false", label: "Inactive" },
                ]}
              />
            )}
          />

          {formErrors.map((err, i) => (
            <p key={i} className="text-red-600 text-sm">
              {String(err)}
            </p>
          ))}

          <form.SubmitButton>{submitLabel}</form.SubmitButton>
        </form.Form>
      </form.AppForm>
    </Box>
  );
}
