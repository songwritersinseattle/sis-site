import { Box } from "~/components/ui/Box";
import type { TierWithFields } from "~/lib/events/tierSettings.server";
import { TierFieldsSection } from "~/components/events/TierFieldsSection";

export function SeriesTierFieldsPanel({ tiers }: { tiers: TierWithFields[] }) {
  return (
    <Box>
      <h3 className="font-bold text-lg mb-4">Registration fields</h3>
      <p className="text-sm text-gray-600 mb-4">
        What an applicant fills in when applying to a tier at an event in this
        series — starting point for every new event materialized in this series
        (#178). An individual event can still further customize its own copy
        from that event&rsquo;s manage page.
      </p>
      {tiers.length === 0 ? (
        <p className="text-gray-500 text-sm">
          This series&rsquo; category has no registration tiers yet, so there
          are no fields to configure.
        </p>
      ) : (
        <TierFieldsSection
          scope="series"
          tiers={tiers}
          emptyMessage="No fields configured for this series — new events will have nothing to ask."
        />
      )}
    </Box>
  );
}
