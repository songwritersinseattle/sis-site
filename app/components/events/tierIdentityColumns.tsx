import { TextLink } from "~/components/ui/TextLink";
import type { DeleteConfirmColumn } from "~/routes/admin/event-categories/components/DeleteConfirmTable";

type TierIdentity = {
  name: string;
  requiresApproval: boolean;
  isPublic: boolean;
  showNamesOnCards: boolean;
};

/** Form field name for a tier's Requires Approval select — read by the category page's updateTiers action. */
export function requiresApprovalFieldName(tierId: number): string {
  return `requiresApproval_${tierId}`;
}

/** Form field name for a tier's Public select — read by the category page's updateTiers action. */
export function isPublicFieldName(tierId: number): string {
  return `isPublic_${tierId}`;
}

/** Form field name for a tier's Names on cards select — read by the category page's updateTiers action. */
export function showNamesOnCardsFieldName(tierId: number): string {
  return `showNamesOnCards_${tierId}`;
}

/**
 * The "what is this tier" columns (name, approval/visibility/cards) shared by every
 * admin table that lists a category's registration tiers — the category's own
 * tier list (TiersPanel) and a series' per-tier defaults panel
 * (SeriesTierDefaultsPanel) — so the two can't drift on how a tier's identity
 * is displayed.
 *
 * `requiresApproval`/`isPublic`/`showNamesOnCards` live on the tier itself (category-scoped, not
 * per-series — see #291 for the lack of an override mechanism), so only
 * TiersPanel passes `editable: true` to let them be changed; the series panel
 * renders them read-only.
 */
export function tierIdentityColumns<T extends TierIdentity>(
  categoryId: number,
  getTierId: (row: T) => number,
  { editable = false }: { editable?: boolean } = {},
): DeleteConfirmColumn<T>[] {
  return [
    {
      header: "Name",
      render: (tier) => (
        <TextLink
          to={`/admin/events/categories/${categoryId}/tiers/${getTierId(tier)}`}
        >
          {tier.name}
        </TextLink>
      ),
    },
    {
      header: "Requires Approval",
      render: (tier) =>
        editable ? (
          <select
            name={requiresApprovalFieldName(getTierId(tier))}
            defaultValue={tier.requiresApproval ? "true" : "false"}
            aria-label={`Requires approval for ${tier.name}`}
            className="border-2 border-black bg-white px-2 py-1 text-sm"
          >
            <option value="false">No</option>
            <option value="true">Yes</option>
          </select>
        ) : tier.requiresApproval ? (
          "Yes"
        ) : (
          "No"
        ),
    },
    {
      header: "Public",
      render: (tier) =>
        editable ? (
          <select
            name={isPublicFieldName(getTierId(tier))}
            defaultValue={tier.isPublic ? "true" : "false"}
            aria-label={`Public for ${tier.name}`}
            className="border-2 border-black bg-white px-2 py-1 text-sm"
          >
            <option value="true">Yes</option>
            <option value="false">No</option>
          </select>
        ) : tier.isPublic ? (
          "Yes"
        ) : (
          "No"
        ),
    },
    {
      header: "Names on Cards",
      render: (tier) =>
        editable ? (
          <select
            name={showNamesOnCardsFieldName(getTierId(tier))}
            defaultValue={tier.showNamesOnCards ? "true" : "false"}
            aria-label={`Show names on event cards for ${tier.name}`}
            className="border-2 border-black bg-white px-2 py-1 text-sm"
          >
            <option value="false">No</option>
            <option value="true">Yes</option>
          </select>
        ) : tier.showNamesOnCards ? (
          "Yes"
        ) : (
          "No"
        ),
    },
  ];
}
