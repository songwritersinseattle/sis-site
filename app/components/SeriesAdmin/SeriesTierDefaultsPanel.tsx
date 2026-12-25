import { useFetcher } from "react-router";
import { Box } from "~/components/ui/Box";
import { tierIdentityColumns } from "~/components/events/tierIdentityColumns";
import type { SeriesTierSetting } from "~/lib/events/tierSettings.server";
import { DeleteConfirmTable } from "~/routes/admin/event-categories/components/DeleteConfirmTable";

/** Form field name for a tier's default-capacity input — read by edit.tsx's updateSeriesTierDefaults action. */
export function capacityFieldName(tierId: number): string {
  return `capacity_${tierId}`;
}

/** Form field name for a tier's default-price input — read by edit.tsx's updateSeriesTierDefaults action. */
export function priceFieldName(tierId: number): string {
  return `price_${tierId}`;
}

/**
 * A series' default capacity/price for every tier of its category — what
 * each of the series' events inherits unless it overrides it (see
 * TierCapacityPanel, the per-event equivalent). Generalizes the old
 * performer-only "max performers" field to any tier, using the same
 * DeleteConfirmTable + tierIdentityColumns the category's own tier list
 * (TiersPanel) uses, so the two can't drift on how a tier is identified.
 *
 * One plain form for the whole table (like CustomFieldsSection elsewhere on
 * this page) rather than a form per cell — a "save every tier at once"
 * button is simpler here than juggling N independent save states for what's
 * usually a handful of tiers, edited together.
 */
export function SeriesTierDefaultsPanel({
  categoryId,
  tiers,
}: {
  categoryId: number;
  tiers: SeriesTierSetting[];
}) {
  const fetcher = useFetcher<{ ok?: boolean; error?: string }>();

  return (
    <Box className="mb-6">
      <h3 className="font-bold text-lg mb-4">Default tier settings</h3>
      <fetcher.Form method="post">
        <input type="hidden" name="_action" value="updateSeriesTierDefaults" />
        <DeleteConfirmTable
          rows={tiers}
          columns={[
            ...tierIdentityColumns<SeriesTierSetting>(
              categoryId,
              (tier) => tier.tierId,
            ),
            {
              header: "Default Capacity",
              render: (tier) => (
                <input
                  type="number"
                  min={1}
                  placeholder="No limit"
                  aria-label={`Default capacity for ${tier.name}`}
                  name={capacityFieldName(tier.tierId)}
                  defaultValue={tier.defaultCapacity ?? ""}
                  className="border-2 border-black bg-white px-2 py-1 w-24 text-sm"
                />
              ),
            },
            {
              header: "Default Price",
              render: (tier) => (
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  placeholder="Free"
                  aria-label={`Default price for ${tier.name}`}
                  name={priceFieldName(tier.tierId)}
                  defaultValue={
                    tier.defaultPrice === null ? "" : tier.defaultPrice / 100
                  }
                  className="border-2 border-black bg-white px-2 py-1 w-24 text-sm"
                />
              ),
            },
          ]}
          getId={(tier) => tier.tierId}
          getLabel={(tier) => tier.name}
          emptyMessage="This series' category has no registration tiers yet."
        />
        {tiers.length > 0 && (
          <div className="flex items-center gap-3 mt-4">
            <button
              type="submit"
              className="border-2 border-black bg-black text-white px-4 py-2 font-bold hover:bg-gray-800 disabled:opacity-50"
              disabled={fetcher.state !== "idle"}
            >
              {fetcher.state !== "idle" ? "Saving…" : "Save"}
            </button>
            {fetcher.state === "idle" && fetcher.data?.ok && (
              <span className="text-green-700 text-sm">Saved!</span>
            )}
            {fetcher.data?.error && (
              <span className="text-red-600 text-sm">{fetcher.data.error}</span>
            )}
          </div>
        )}
      </fetcher.Form>
    </Box>
  );
}
