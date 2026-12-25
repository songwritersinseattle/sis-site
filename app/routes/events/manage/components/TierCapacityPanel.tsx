import { useState } from "react";
import { useWhenChanged } from "~/lib/hooks/useWhenChanged";
import { useFetcher } from "react-router";
import { formOptions, mergeForm, useStore } from "@tanstack/react-form";
import { useTransform } from "@tanstack/react-form-remix";
import z from "zod";
import { Box } from "~/components/ui/Box";
import { TextButton } from "~/components/ui/TextButton";
import { Heading2 } from "~/components/ui/Typography";
import type { EventTierSetting } from "~/lib/events/tierSettings.server";
import { useAppForm } from "~/lib/form-contexts";
import { formatCents } from "~/lib/money";
import { numberOrNullCodec } from "~/lib/zod-utils";

/**
 * The three states an event's capacity for one tier can be in, matching what
 * event_tier_settings can express: no row at all (inherit), a row with a null
 * capacity (explicitly unlimited for this event), or a row with a number.
 */
export const tierCapacityFormSchema = z.object({
  mode: z.enum(["inherit", "unlimited", "limited"]),
  capacity: numberOrNullCodec,
});

export const tierCapacityFormOptions = formOptions({
  defaultValues: {
    mode: "inherit",
    capacity: null,
  } as z.infer<typeof tierCapacityFormSchema>,
});

export type TierCapacityMode = z.infer<typeof tierCapacityFormSchema>["mode"];

/**
 * Just two states, unlike capacity's three — price has no "presence wins"
 * complication (see EventTierSetting.override's doc comment), so "override"
 * covers both an explicit price and an explicit free (priceDollars: 0).
 */
export const tierPriceFormSchema = z.object({
  mode: z.enum(["inherit", "override"]),
  priceDollars: numberOrNullCodec,
});

export const tierPriceFormOptions = formOptions({
  defaultValues: {
    mode: "inherit",
    priceDollars: null,
  } as z.infer<typeof tierPriceFormSchema>,
});

export type TierPriceMode = z.infer<typeof tierPriceFormSchema>["mode"];

function capacityLabel(capacity: number | null): string {
  return capacity === null ? "No limit" : String(capacity);
}

function priceLabel(cents: number | null): string {
  return cents === null || cents === 0 ? "Free" : formatCents(cents);
}

function modeForTier(tier: EventTierSetting): TierCapacityMode {
  if (tier.override === null) return "inherit";
  return tier.override.capacity === null ? "unlimited" : "limited";
}

function modeForPrice(tier: EventTierSetting): TierPriceMode {
  return tier.override?.price == null ? "inherit" : "override";
}

export function TierCapacityPanel({
  tiers,
  hasSeries,
}: {
  tiers: EventTierSetting[];
  hasSeries: boolean;
}) {
  return (
    <section>
      <Heading2 className="mb-4">Registration capacity &amp; pricing</Heading2>
      {tiers.length === 0 ? (
        <p className="text-gray-500">
          This event&rsquo;s category has no registration tiers yet, so there
          are no capacities to set.
        </p>
      ) : (
        <Box>
          <ul className="divide-y divide-gray-200 -my-3">
            {tiers.map((tier) => (
              <TierCapacityRow
                key={tier.tierId}
                tier={tier}
                hasSeries={hasSeries}
              />
            ))}
          </ul>
        </Box>
      )}
    </section>
  );
}

function TierCapacityRow({
  tier,
  hasSeries,
}: {
  tier: EventTierSetting;
  hasSeries: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const saveFetcher = useFetcher<{ ok?: boolean; error?: string }>();
  const clearFetcher = useFetcher<{ ok?: boolean; error?: string }>();
  const openFetcher = useFetcher<{ ok?: boolean; error?: string }>();

  const mode = modeForTier(tier);
  const capacity = tier.override?.capacity ?? tier.effectiveCapacity;

  const form = useAppForm({
    ...tierCapacityFormOptions,
    validators: {
      onSubmit: ({ value }) =>
        value.mode === "limited" && (value.capacity ?? 0) < 1
          ? "Enter a capacity of 1 or more"
          : undefined,
    },
    transform: useTransform(
      (baseForm) => mergeForm(baseForm, { values: { mode, capacity } }),
      [mode, capacity],
    ),
    onSubmit: ({ value }) =>
      saveFetcher.submit(
        {
          ...tierCapacityFormSchema.encode(value),
          _action: "setTierCapacity",
          tierId: String(tier.tierId),
        },
        { method: "post" },
      ),
  });

  const formErrors = useStore(form.store, (state) => state.errors);

  useWhenChanged(
    saveFetcher.state === "idle" && saveFetcher.data?.ok === true,
    (saved) => {
      if (saved) setEditing(false);
    },
  );

  const error = saveFetcher.data?.error ?? clearFetcher.data?.error;
  const overCapacity =
    tier.effectiveCapacity !== null &&
    tier.confirmedCount > tier.effectiveCapacity;

  // Without a series there's nothing to inherit from, so "no limit" and "no
  // override" are the same thing — offer only the former, and store it as an
  // absent row rather than a row that says nothing.
  const modeOptions: { value: TierCapacityMode; label: string }[] = hasSeries
    ? [
        {
          value: "inherit",
          label: `Use the series default (${capacityLabel(tier.seriesDefaultCapacity)})`,
        },
        { value: "unlimited", label: "No limit for this event" },
        { value: "limited", label: "Limit this event to…" },
      ]
    : [
        { value: "inherit", label: "No limit" },
        { value: "limited", label: "Limit to…" },
      ];

  return (
    <li className="py-3">
      <p className="text-sm">
        <span className="font-medium">{tier.name}</span>
        {tier.requiresApproval && (
          <span className="text-gray-500"> · approval required</span>
        )}
        {!tier.isPublic && <span className="text-gray-500"> · not public</span>}
      </p>
      <p className="text-sm text-gray-600">
        {tier.confirmedCount} registered ·{" "}
        {capacityLabel(tier.effectiveCapacity)}
        {tier.override === null
          ? hasSeries && " (series default)"
          : hasSeries
            ? ` (overrides series default of ${capacityLabel(tier.seriesDefaultCapacity)})`
            : " (set for this event)"}
        {overCapacity && (
          <span className="text-red-600">
            {" "}
            — over capacity, please remove registrations manually
          </span>
        )}
      </p>
      <p className="text-sm text-gray-600">
        Registration:{" "}
        <span
          className={
            tier.effectiveRegistrationOpen
              ? "text-green-700 font-medium"
              : "text-red-600 font-medium"
          }
        >
          {tier.effectiveRegistrationOpen ? "Open" : "Closed"}
        </span>{" "}
        <TextButton
          size="xs"
          disabled={openFetcher.state !== "idle"}
          onClick={() =>
            openFetcher.submit(
              {
                _action: "setTierRegistrationOpen",
                tierId: String(tier.tierId),
                registrationOpen: tier.effectiveRegistrationOpen
                  ? "false"
                  : "true",
              },
              { method: "post" },
            )
          }
        >
          {tier.effectiveRegistrationOpen
            ? "Close registration"
            : "Reopen registration"}
        </TextButton>
      </p>
      {openFetcher.data?.error && (
        <p className="text-red-600 text-sm mt-1">{openFetcher.data.error}</p>
      )}

      <div className="mt-1 flex items-center gap-3 flex-wrap">
        {!editing && (
          <TextButton size="xs" onClick={() => setEditing(true)}>
            {tier.override === null ? "Override for this event" : "Edit"}
          </TextButton>
        )}
        {tier.override !== null && !editing && hasSeries && (
          <TextButton
            size="xs"
            className="text-red-600"
            disabled={clearFetcher.state !== "idle"}
            onClick={() =>
              clearFetcher.submit(
                {
                  _action: "setTierCapacity",
                  tierId: String(tier.tierId),
                  mode: "inherit",
                  capacity: "",
                },
                { method: "post" },
              )
            }
          >
            Remove override
          </TextButton>
        )}
      </div>

      {error && <p className="text-red-600 text-sm mt-2">{error}</p>}

      {editing && (
        <form.AppForm>
          <form.Form className="mt-3 space-y-3" noValidate>
            <form.AppField
              name="mode"
              children={(field) => (
                <field.SelectField
                  label={`Capacity for ${tier.name}`}
                  options={modeOptions}
                />
              )}
            />
            <form.Subscribe selector={(state) => state.values.mode}>
              {(selectedMode) =>
                selectedMode === "limited" && (
                  // The bound input is w-full, so constrain it from outside.
                  <div className="w-40">
                    <form.AppField
                      name="capacity"
                      children={(field) => (
                        <field.TextField
                          label="Maximum registrations"
                          type="number"
                          min={1}
                        />
                      )}
                    />
                  </div>
                )
              }
            </form.Subscribe>
            {formErrors.map((err, index) => (
              <p key={index} className="text-red-600 text-sm">
                {String(err)}
              </p>
            ))}
            <div className="flex items-center gap-3">
              <form.SubmitButton
                className="text-xs py-1 px-3"
                submittingContent="Saving…"
              >
                Save
              </form.SubmitButton>
              <TextButton
                size="xs"
                onClick={() => {
                  form.reset();
                  setEditing(false);
                }}
              >
                Cancel
              </TextButton>
            </div>
          </form.Form>
        </form.AppForm>
      )}

      <div className="mt-3 pt-3 border-t border-gray-200">
        <TierPriceRow tier={tier} hasSeries={hasSeries} />
      </div>
    </li>
  );
}

function TierPriceRow({
  tier,
  hasSeries,
}: {
  tier: EventTierSetting;
  hasSeries: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const saveFetcher = useFetcher<{ ok?: boolean; error?: string }>();
  const clearFetcher = useFetcher<{ ok?: boolean; error?: string }>();

  const mode = modeForPrice(tier);
  const overridePriceCents = tier.override?.price ?? null;
  const priceDollars =
    (overridePriceCents ?? tier.effectivePrice) === null
      ? null
      : (overridePriceCents ?? tier.effectivePrice)! / 100;

  const form = useAppForm({
    ...tierPriceFormOptions,
    validators: {
      onSubmit: ({ value }) =>
        value.mode === "override" &&
        (value.priceDollars === null || value.priceDollars < 0)
          ? "Enter a price of $0 or more"
          : undefined,
    },
    transform: useTransform(
      (baseForm) => mergeForm(baseForm, { values: { mode, priceDollars } }),
      [mode, priceDollars],
    ),
    onSubmit: ({ value }) =>
      saveFetcher.submit(
        {
          ...tierPriceFormSchema.encode(value),
          _action: "setTierPrice",
          tierId: String(tier.tierId),
        },
        { method: "post" },
      ),
  });

  const formErrors = useStore(form.store, (state) => state.errors);

  useWhenChanged(
    saveFetcher.state === "idle" && saveFetcher.data?.ok === true,
    (saved) => {
      if (saved) setEditing(false);
    },
  );

  const error = saveFetcher.data?.error ?? clearFetcher.data?.error;
  const hasPriceOverride = overridePriceCents !== null;

  const priceOptions: { value: TierPriceMode; label: string }[] = hasSeries
    ? [
        {
          value: "inherit",
          label: `Use the series default (${priceLabel(tier.seriesDefaultPrice)})`,
        },
        { value: "override", label: "Set a price for this event…" },
      ]
    : [
        { value: "inherit", label: "Free" },
        { value: "override", label: "Charge…" },
      ];

  return (
    <>
      <p className="text-sm text-gray-600">
        Price: {priceLabel(tier.effectivePrice)}
        {!hasPriceOverride
          ? hasSeries && " (series default)"
          : hasSeries
            ? ` (overrides series default of ${priceLabel(tier.seriesDefaultPrice)})`
            : " (set for this event)"}
      </p>

      <div className="mt-1 flex items-center gap-3 flex-wrap">
        {!editing && (
          <TextButton size="xs" onClick={() => setEditing(true)}>
            {hasPriceOverride ? "Edit price" : "Set a price for this event"}
          </TextButton>
        )}
        {hasPriceOverride && !editing && hasSeries && (
          <TextButton
            size="xs"
            className="text-red-600"
            disabled={clearFetcher.state !== "idle"}
            onClick={() =>
              clearFetcher.submit(
                {
                  _action: "setTierPrice",
                  tierId: String(tier.tierId),
                  mode: "inherit",
                  priceDollars: "",
                },
                { method: "post" },
              )
            }
          >
            Remove price override
          </TextButton>
        )}
      </div>

      {error && <p className="text-red-600 text-sm mt-2">{error}</p>}

      {editing && (
        <form.AppForm>
          <form.Form className="mt-3 space-y-3" noValidate>
            <form.AppField
              name="mode"
              children={(field) => (
                <field.SelectField
                  label={`Price for ${tier.name}`}
                  options={priceOptions}
                />
              )}
            />
            <form.Subscribe selector={(state) => state.values.mode}>
              {(selectedMode) =>
                selectedMode === "override" && (
                  // The bound input is w-full, so constrain it from outside.
                  <div className="w-40">
                    <form.AppField
                      name="priceDollars"
                      children={(field) => (
                        <field.TextField
                          label="Price (USD)"
                          type="number"
                          min={0}
                          step="0.01"
                        />
                      )}
                    />
                  </div>
                )
              }
            </form.Subscribe>
            {formErrors.map((err, index) => (
              <p key={index} className="text-red-600 text-sm">
                {String(err)}
              </p>
            ))}
            <div className="flex items-center gap-3">
              <form.SubmitButton
                className="text-xs py-1 px-3"
                submittingContent="Saving…"
              >
                Save
              </form.SubmitButton>
              <TextButton
                size="xs"
                onClick={() => {
                  form.reset();
                  setEditing(false);
                }}
              >
                Cancel
              </TextButton>
            </div>
          </form.Form>
        </form.AppForm>
      )}
    </>
  );
}
