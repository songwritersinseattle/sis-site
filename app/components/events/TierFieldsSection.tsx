import type { TierWithFields } from "~/lib/events/tierSettings.server";
import { TierFieldsList } from "~/components/events/TierFieldsList";

/**
 * The per-tier list of application/RSVP fields, shared by
 * EventTierFieldsPanel and SeriesTierFieldsPanel — each tier's approval/
 * public badges plus its own TierFieldsList, wired to whichever level's
 * add/delete actions `scope` names. The two panels' own chrome (heading,
 * intro copy, Box placement) differs enough between the event and series
 * manage pages that it stays in each panel rather than folding in here.
 */
export function TierFieldsSection({
  scope,
  tiers,
  emptyMessage,
}: {
  scope: "event" | "series";
  tiers: TierWithFields[];
  emptyMessage: string;
}) {
  const addActionName =
    scope === "series" ? "addSeriesTierField" : "addEventTierField";
  const deleteActionName =
    scope === "series" ? "deleteSeriesTierField" : "deleteEventTierField";

  return (
    <ul className="divide-y divide-gray-200 -my-3">
      {tiers.map((tier) => (
        <li key={tier.tierId} className="py-3">
          <p className="text-sm mb-2">
            <span className="font-medium">{tier.name}</span>
            {tier.requiresApproval && (
              <span className="text-gray-500"> · approval required</span>
            )}
            {!tier.isPublic && (
              <span className="text-gray-500"> · not public</span>
            )}
          </p>
          <TierFieldsList
            fields={tier.fields}
            addActionName={addActionName}
            deleteActionName={deleteActionName}
            hiddenFields={{ tierId: String(tier.tierId) }}
            emptyMessage={emptyMessage}
          />
        </li>
      ))}
    </ul>
  );
}
