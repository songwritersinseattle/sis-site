import { Heading2 } from "~/components/ui/Typography";
import { Box } from "~/components/ui/Box";
import type { TierWithFields } from "~/lib/events/tierSettings.server";
import { TierFieldsSection } from "~/components/events/TierFieldsSection";

export function EventTierFieldsPanel({ tiers }: { tiers: TierWithFields[] }) {
  return (
    <section>
      <Heading2 className="mb-4">Registration fields</Heading2>
      {tiers.length === 0 ? (
        <p className="text-gray-500">
          This event&rsquo;s category has no registration tiers yet, so there
          are no fields to configure.
        </p>
      ) : (
        <Box>
          <TierFieldsSection
            scope="event"
            tiers={tiers}
            emptyMessage="No fields configured for this event — the form will have nothing to ask."
          />
        </Box>
      )}
    </section>
  );
}
