import { useCallback, useEffect, useRef, useState } from "react";
import { useFetcher } from "react-router";
import { readDbContext } from "~/lib/db-context";
import { userContext } from "~/lib/auth-context";
import { manageEventContext } from "~/lib/events/manageEventContext";
import {
  getApprovalTiersForCategory,
  getEventTierFieldsForTiers,
  getPublicRegistrationTiers,
} from "~/lib/events/tiers.server";
import {
  countHeldSpots,
  getEffectiveTierCapacity,
} from "~/lib/events/capacity.server";
import { getEffectiveTierPrice } from "~/lib/events/pricing.server";
import {
  MANUAL_PAYMENT_METHODS,
  registerMemberManually,
  type ManualPaymentMethod,
} from "~/lib/events/manualRegistration.server";
import {
  cancelRegistrationAsHostAndNotify,
  notifyMemberRegisteredByHost,
} from "~/lib/events/rsvpNotifications.server";
import { formatCents } from "~/lib/money";
import {
  addManualPerformer,
  getEventRosters,
  removeFromRoster,
} from "~/lib/events/roster.server";
import { getEventRegistrants } from "~/lib/events/rsvp.server";
import { getEventTierFields } from "~/lib/events/tiers.server";
import {
  updateRegistrationDetails,
  type ManualPaymentEdit,
} from "~/lib/events/registrationEdit.server";
import type { EventRegistrant } from "~/lib/events/rsvp.server";
import { getEventAbility } from "~/lib/events/eventAbility.server";
import {
  approveRequestAction,
  rejectRequestAction,
  reassignRequestAction,
} from "~/lib/events/registrationRequestActions.server";
import {
  paymentStatusLabel,
  registrantPaymentLabel,
  toRequestDisplay,
  type RegistrationRequestDisplay,
  type RosterEntryDisplay,
} from "~/lib/events/display";
import { attachPastPerformances } from "~/lib/events/applicantHistory.server";
import { attachApplicantProfiles } from "~/lib/events/applicantProfile.server";
import { RequestsTable } from "~/components/SeriesAdmin/RequestsTable";
import { RosterEntryDetailDialog } from "~/components/SeriesAdmin/RosterEntryDetailDialog";
import { useAppForm } from "~/lib/form-contexts";
import { Dialog } from "radix-ui";
import { Box } from "~/components/ui/Box";
import { Modal } from "~/components/ui/Modal";
import { Button } from "~/components/ui/Button";
import { ConfirmDialog } from "~/components/ui/ConfirmDialog";
import { TextButton } from "~/components/ui/TextButton";
import { Heading2 } from "~/components/ui/Typography";
import { Route } from "./+types/attendees";
import { listRequestsForEvents } from "~/lib/repositories/registrationRequests.server";
import { findRegistrationById } from "~/lib/repositories/registrations.server";

export async function loader({ context }: Route.LoaderArgs) {
  const db = context.get(readDbContext);
  const { event, series, effective } = context.get(manageEventContext)!;
  const canReview = (await getEventAbility(context, event.id)).canOne(
    "review",
    "RegistrationRequest",
    { eventId: event.id },
  );

  // Every approval-required tier of this event's category, not just the one
  // slugged "performer" (#171) — this is the only admin surface a host has
  // for a standalone event (series-backed ones are also reachable from
  // /admin/events/series, but a host without site-wide admin needs this page to
  // work regardless).
  const approvalTiers = await getApprovalTiersForCategory(effective.categoryId);
  const approvalTierIds = approvalTiers.map((tier) => tier.id);
  const tierNameById = new Map(approvalTiers.map((t) => [t.id, t.name]));
  const showTierNames = approvalTiers.length > 1;

  const fieldsByTier = await getEventTierFieldsForTiers(
    event.id,
    approvalTierIds,
  );

  const rostersByTier = await Promise.all(
    approvalTiers.map((tier) => getEventRosters([event.id], tier.id)),
  );
  const rosterEntries: RosterEntryDisplay[] = approvalTiers.flatMap((tier, i) =>
    (rostersByTier[i].get(event.id) ?? []).map((entry) => ({
      ...entry,
      tierName: showTierNames ? tier.name : undefined,
    })),
  );

  const rawRequests =
    approvalTierIds.length > 0
      ? await listRequestsForEvents(db, [event.id], approvalTierIds)
      : [];
  const requests: RegistrationRequestDisplay[] = await attachApplicantProfiles(
    await attachPastPerformances(
      rawRequests.map((r) =>
        toRequestDisplay(
          r,
          fieldsByTier.get(r.tierId) ?? [],
          undefined,
          showTierNames ? tierNameById.get(r.tierId) : undefined,
        ),
      ),
    ),
  );

  // Per-tier capacity, for gating each request's/roster's own tier's
  // Approve action rather than one shared "isFull" for every tier.
  const tierCapacities = new Map(
    await Promise.all(
      approvalTiers.map(async (tier, i) => {
        const max = await getEffectiveTierCapacity(
          event.id,
          tier.id,
          series?.id ?? null,
        );
        const count = rostersByTier[i].get(event.id)?.length ?? 0;
        return [tier.id, { max, count }] as const;
      }),
    ),
  );

  // Feeds the "add someone to the roster" form per approval tier (manually
  // adding a performer skips the apply flow entirely, e.g. for a last-minute
  // fill-in who never submitted an application) — tier-generic, not just
  // the tier named "Performer", matching the rest of this file's treatment
  // of approval tiers.
  const addToRosterTiers = approvalTiers.map((tier) => {
    const capacity = tierCapacities.get(tier.id);
    return {
      tierId: tier.id,
      tierName: showTierNames ? tier.name : null,
      fields: fieldsByTier.get(tier.id) ?? [],
      isFull: capacity
        ? capacity.max !== null && capacity.count >= capacity.max
        : false,
    };
  });

  const publicTiers = await getPublicRegistrationTiers(effective.categoryId);
  const rsvpTiers = publicTiers.filter((tier) => !tier.requiresApproval);
  const rsvpSections = await Promise.all(
    rsvpTiers.map(async (tier) => ({
      tierId: tier.id,
      label: tier.name,
      registrants: await getEventRegistrants(event.id, tier.id),
      // The tier's questions, so an organizer can correct an attendee's
      // answers (#369).
      fields: (await getEventTierFields(event.id, tier.id)).map(
        ({ slug, label, fieldType, required }) => ({
          slug,
          label,
          fieldType,
          required,
        }),
      ),
    })),
  );

  // Feeds the "register a member" form per plain RSVP tier (#369): the tier's
  // price pre-fills the amount received, and whether it's full decides if the
  // organizer needs to tick the capacity override.
  const registerMemberTiers: RegisterMemberTier[] = await Promise.all(
    rsvpTiers.map(async (tier) => {
      const capacity = await getEffectiveTierCapacity(
        event.id,
        tier.id,
        series?.id ?? null,
      );
      const held =
        capacity === null
          ? 0
          : await countHeldSpots(event.id, tier.id, new Date());
      return {
        tierId: tier.id,
        tierName: rsvpTiers.length > 1 ? tier.name : null,
        price: await getEffectiveTierPrice(
          event.id,
          tier.id,
          series?.id ?? null,
        ),
        isFull: capacity !== null && held >= capacity,
      };
    }),
  );

  return {
    canReview,
    rosterEntries,
    requests,
    tierCapacities: Object.fromEntries(tierCapacities),
    addToRosterTiers,
    registerMemberTiers,
    rsvpSections,
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const db = context.get(readDbContext);
  const { event, series, effective } = context.get(manageEventContext)!;
  const currentUser = context.get(userContext);
  const eventId = event.id;
  const formData = await request.formData();
  const actionType = formData.get("_action") as string;

  switch (actionType) {
    // Derives the request's own tier rather than assuming a single approval
    // tier — a request against any approval-required tier can land here
    // (#171). Checked against the request's own event, not the route's
    // eventId — manage-layout.tsx's middleware only proves the caller can
    // manage *this* event, not that this request belongs to it (#181).
    case "approveRequest":
      return approveRequestAction(
        Number(formData.get("requestId")),
        currentUser,
      );

    case "rejectRequest":
      return rejectRequestAction(
        Number(formData.get("requestId")),
        currentUser,
      );

    case "reassignRequest":
      return reassignRequestAction(
        Number(formData.get("requestId")),
        Number(formData.get("targetEventId")),
        currentUser,
      );

    // Manually adding/removing a roster entry skips the apply flow entirely
    // (e.g. a last-minute fill-in who never submitted an application) —
    // tier-generic, not just a tier named "Performer" (unlike the admin-only
    // page this replaces, #290), matching how the rest of this file treats
    // approval tiers.
    case "addToRoster": {
      // tierId arrives from the client and must be one of this event's own
      // approval-required tiers — same re-validation shape as
      // registration.tsx's tier settings actions.
      const tierId = Number(formData.get("tierId"));
      const approvalTiers = await getApprovalTiersForCategory(
        effective.categoryId,
      );
      if (!approvalTiers.some((tier) => tier.id === tierId)) {
        return { error: "That registration tier isn't part of this event" };
      }

      const userId = formData.get("userId");
      if (typeof userId !== "string" || userId === "") {
        return { error: "Choose a member to add" };
      }

      const fieldsByTier = await getEventTierFieldsForTiers(eventId, [tierId]);
      const fields = fieldsByTier.get(tierId) ?? [];
      const answers = Object.fromEntries(
        fields.map((field) => {
          const raw = formData.get(field.slug);
          return [
            field.slug,
            typeof raw === "string" && raw.trim() !== "" ? raw.trim() : null,
          ];
        }),
      );
      const notes = (formData.get("notes") as string) || null;
      const capacity = await getEffectiveTierCapacity(
        eventId,
        tierId,
        series?.id ?? null,
      );
      return addManualPerformer(
        eventId,
        tierId,
        userId,
        answers,
        notes,
        capacity,
      );
    }

    // An organizer registering a member for a plain RSVP tier on their
    // behalf, with the payment (if any) recorded as received outside Stripe
    // (#369).
    case "registerMember": {
      // tierId arrives from the client and must be one of this event's own
      // plain RSVP tiers — same re-validation as addToRoster above, for the
      // opposite kind of tier.
      const tierId = Number(formData.get("tierId"));
      const publicTiers = await getPublicRegistrationTiers(
        effective.categoryId,
      );
      if (!publicTiers.some((t) => t.id === tierId && !t.requiresApproval)) {
        return { error: "That registration tier isn't part of this event" };
      }

      const userId = formData.get("userId");
      if (typeof userId !== "string" || userId === "") {
        return { error: "Choose a member to register" };
      }

      const amountRaw = String(formData.get("amount") ?? "").trim();
      const dollars = amountRaw === "" ? 0 : Number(amountRaw);
      if (!Number.isFinite(dollars) || dollars < 0) {
        return { error: "Enter the amount received as a dollar amount" };
      }
      const amount = Math.round(dollars * 100);

      const method = formData.get("method");
      if (
        amount > 0 &&
        !MANUAL_PAYMENT_METHODS.includes(method as ManualPaymentMethod)
      ) {
        return { error: "Choose how the payment was received" };
      }

      const result = await registerMemberManually({
        eventId,
        tierId,
        seriesId: series?.id ?? null,
        userId,
        recordedByUserId: currentUser!.id,
        payment:
          amount > 0 ? { method: method as ManualPaymentMethod, amount } : null,
        overrideCapacity: formData.get("overrideCapacity") === "on",
        notes: ((formData.get("notes") as string) || "").trim() || null,
      });
      if ("error" in result) return result;

      await notifyMemberRegisteredByHost(eventId, userId);
      return { ok: true };
    }

    // An organizer correcting an existing attendee's registration: notes,
    // answers, and — for money recorded by hand — the payment (#369).
    case "updateRegistration": {
      // The form only renders payment inputs when the payment is editable (no
      // payment yet, or one recorded by hand), so their absence means "leave
      // payment alone".
      let payment: ManualPaymentEdit | null | undefined;
      if (formData.get("paymentEditable") === "1") {
        const amountRaw = String(formData.get("amount") ?? "").trim();
        const dollars = amountRaw === "" ? 0 : Number(amountRaw);
        if (!Number.isFinite(dollars) || dollars < 0) {
          return { error: "Enter the amount received as a dollar amount" };
        }
        const amount = Math.round(dollars * 100);
        const method = formData.get("method");
        const status = formData.get("status");
        if (amount === 0) {
          payment = null;
        } else if (
          !MANUAL_PAYMENT_METHODS.includes(method as ManualPaymentMethod)
        ) {
          return { error: "Choose how the payment was received" };
        } else if (status !== "succeeded" && status !== "refunded") {
          return { error: "Choose whether the payment was kept or refunded" };
        } else {
          payment = {
            method: method as ManualPaymentMethod,
            amount,
            status,
          };
        }
      }

      // Every `answer:<slug>` field; updateRegistrationDetails keeps only the
      // slugs that belong to the registration's own tier.
      const answers: Record<string, string | null> = {};
      for (const [key, value] of formData.entries()) {
        if (key.startsWith("answer:") && typeof value === "string") {
          answers[key.slice("answer:".length)] = value;
        }
      }

      return updateRegistrationDetails({
        eventId,
        registrationId: Number(formData.get("registrationId")),
        recordedByUserId: currentUser!.id,
        notes: ((formData.get("notes") as string) || "").trim() || null,
        answers,
        payment,
      });
    }

    case "cancelRegistration": {
      const result = await cancelRegistrationAsHostAndNotify(
        eventId,
        Number(formData.get("registrationId")),
        await getEventAbility(context, eventId),
      );
      if ("error" in result) return result;
      return { ok: true };
    }

    case "removeFromRoster": {
      const rosterEntryId = Number(formData.get("rosterEntryId"));
      // Checked against the entry's own event, not the route's eventId —
      // same reasoning as approveRequest above (#181): manage-layout.tsx's
      // middleware only proves the caller can manage *this* event.
      const entry = await findRegistrationById(db, rosterEntryId);
      if (!entry || entry.eventId !== eventId) {
        throw new Response("Forbidden", { status: 403 });
      }
      return removeFromRoster(rosterEntryId);
    }

    default:
      throw new Response("Bad Request", { status: 400 });
  }
}

export default function AttendeesTab({ loaderData }: Route.ComponentProps) {
  const {
    requests,
    tierCapacities,
    canReview,
    rosterEntries,
    rsvpSections,
    addToRosterTiers,
    registerMemberTiers,
  } = loaderData;

  return (
    <>
      <ApplicationsSection
        requests={requests}
        tierCapacities={tierCapacities}
        canReview={canReview}
      />

      <AttendeesSection
        rosterEntries={rosterEntries}
        rsvpSections={rsvpSections}
        addToRosterTiers={addToRosterTiers}
        registerMemberTiers={registerMemberTiers}
      />
    </>
  );
}

function ApplicationsSection({
  requests,
  tierCapacities,
  canReview,
}: {
  requests: RegistrationRequestDisplay[];
  tierCapacities: Record<number, { max: number | null; count: number }>;
  canReview: boolean;
}) {
  function isTierFull(tierId: number): boolean {
    const capacity = tierCapacities[tierId];
    if (!capacity) return false;
    return capacity.max !== null && capacity.count >= capacity.max;
  }

  if (requests.length === 0) return null;

  return (
    <section>
      <RequestsTable
        requests={requests}
        title="Applications"
        isFull={(req) => isTierFull(req.tierId)}
        canReview={() => canReview}
        showPreferredDate={false}
      />
    </section>
  );
}

function AttendeesSection({
  rosterEntries,
  rsvpSections,
  addToRosterTiers,
  registerMemberTiers,
}: {
  rosterEntries: RosterEntryDisplay[];
  rsvpSections: {
    tierId: number;
    label: string;
    registrants: EventRegistrant[];
    fields: TierQuestion[];
  }[];
  addToRosterTiers: AddToRosterTier[];
  registerMemberTiers: RegisterMemberTier[];
}) {
  const [selected, setSelected] = useState<RosterEntryDisplay | null>(null);

  const hasAny =
    rosterEntries.length > 0 ||
    rsvpSections.some((s) => s.registrants.length > 0);

  // The roster can span several approval-required tiers, each with its own
  // database-driven application fields — one column per distinct slug seen
  // across them, in first-seen order, rather than a fixed set of columns
  // (#171 follow-up).
  const answerColumns = [
    ...new Map(
      rosterEntries.flatMap((e) => e.answers.map((a) => [a.slug, a.label])),
    ).entries(),
  ].map(([slug, label]) => ({ slug, label }));
  const showTierColumn = rosterEntries.some((entry) => entry.tierName);

  return (
    <section>
      <Heading2 className="mb-4">Attendees</Heading2>
      {!hasAny && <p className="text-gray-500">Nobody has RSVPed yet.</p>}

      {rosterEntries.length > 0 && (
        <div className="mb-6">
          <h3 className="font-serif text-lg font-bold mb-2">
            Roster ({rosterEntries.length})
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b-2 border-black text-left">
                  <th className="pb-2 pr-4">Name</th>
                  {showTierColumn && <th className="pb-2 pr-4">Tier</th>}
                  <th className="pb-2 pr-4">Email</th>
                  {answerColumns.map((col) => (
                    <th key={col.slug} className="pb-2 pr-4">
                      {col.label}
                    </th>
                  ))}
                  <th className="pb-2 pr-4">Notes</th>
                  <th className="pb-2 pr-4">Payment</th>
                  <th className="pb-2">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rosterEntries.map((entry) => (
                  <RosterRow
                    key={entry.id}
                    entry={entry}
                    showTierColumn={showTierColumn}
                    answerColumns={answerColumns}
                    onView={() => setSelected(entry)}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {rsvpSections
        .filter((section) => section.registrants.length > 0)
        .map((section) => {
          // Same "one column per distinct answer slug, first-seen order"
          // treatment the approval-tier roster table above uses, scoped to
          // this section's own tier (#174, extending #171's registrant
          // answer columns to RSVP tiers).
          const answerColumns = [
            ...new Map(
              section.registrants.flatMap((r) =>
                r.answers.map((a) => [a.slug, a.label]),
              ),
            ).entries(),
          ].map(([slug, label]) => ({ slug, label }));

          return (
            <div key={section.tierId} className="mb-6">
              <h3 className="font-serif text-lg font-bold mb-2">
                {section.label} ({section.registrants.length})
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr className="border-b-2 border-black text-left">
                      <th className="pb-2 pr-4">Name</th>
                      <th className="pb-2 pr-4">Email</th>
                      {answerColumns.map((col) => (
                        <th key={col.slug} className="pb-2 pr-4">
                          {col.label}
                        </th>
                      ))}
                      <th className="pb-2 pr-4">Status</th>
                      <th className="pb-2 pr-4">Payment</th>
                      <th className="pb-2">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {section.registrants.map((registrant) => (
                      <RegistrantRow
                        key={registrant.id}
                        registrant={registrant}
                        fields={section.fields}
                        answerColumns={answerColumns}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })}

      <RosterEntryDetailDialog
        entry={selected}
        onOpenChange={(open) => !open && setSelected(null)}
      />

      <RegisterMemberSection tiers={registerMemberTiers} />

      {addToRosterTiers.map((tier) => (
        <div key={tier.tierId} className="mb-6">
          <h3 className="font-serif text-lg font-bold mb-2">
            Add {tier.tierName ? `to ${tier.tierName}` : "to roster"}
          </h3>
          <AddToRosterForm tier={tier} />
        </div>
      ))}
    </section>
  );
}

type AddToRosterTier = {
  tierId: number;
  tierName: string | null;
  fields: {
    id: number;
    slug: string;
    label: string;
    fieldType: "text" | "textarea";
    required: boolean;
  }[];
  isFull: boolean;
};

/**
 * Manually adding someone skips the TanStack-form-driven apply flow
 * entirely — its questions are this tier's database-driven fields, which
 * have no fixed shape to build a zod schema from. A plain native form
 * submission (like CustomFieldsSection's updateCustomFields pattern)
 * collects every field by its own slug as the input name, read back with
 * formData.get(field.slug) server-side.
 *
 * The one exception is which member is being added (#349): every roster
 * entry belongs to a site account, so a TanStack form holds just that
 * UserPickerField's value and mirrors it into a hidden `userId` input.
 */
function AddToRosterForm({ tier }: { tier: AddToRosterTier }) {
  const fetcher = useFetcher<{ ok: boolean; error?: string }>();
  const memberForm = useAppForm({
    defaultValues: { userId: null as string | null },
  });

  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data?.ok) memberForm.reset();
  }, [fetcher.state, fetcher.data, memberForm]);

  return (
    <Box>
      <fetcher.Form method="post">
        <input type="hidden" name="_action" value="addToRoster" />
        <input type="hidden" name="tierId" value={tier.tierId} />
        <memberForm.Subscribe
          selector={(state) => state.values.userId}
          children={(userId) => (
            <input type="hidden" name="userId" value={userId ?? ""} />
          )}
        />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
          <div className="md:col-span-2">
            <memberForm.AppField
              name="userId"
              children={(field) => (
                <field.UserPickerField label="Member account *" />
              )}
            />
          </div>
          {tier.fields.map((field) => (
            <div
              key={field.id}
              className={
                field.fieldType === "textarea" ? "md:col-span-2" : undefined
              }
            >
              <label
                htmlFor={`add-to-roster-${tier.tierId}-${field.slug}`}
                className="block font-bold mb-1 text-sm"
              >
                {field.label}
                {field.required && " *"}
              </label>
              {field.fieldType === "textarea" ? (
                <textarea
                  id={`add-to-roster-${tier.tierId}-${field.slug}`}
                  name={field.slug}
                  required={field.required}
                  className="w-full border-2 border-black p-2 text-sm"
                  rows={2}
                />
              ) : (
                <input
                  id={`add-to-roster-${tier.tierId}-${field.slug}`}
                  type="text"
                  name={field.slug}
                  required={field.required}
                  className="w-full border-2 border-black p-2 text-sm"
                />
              )}
            </div>
          ))}
          <div className="md:col-span-2">
            <label
              htmlFor={`add-to-roster-${tier.tierId}-notes`}
              className="block font-bold mb-1 text-sm"
            >
              Notes
            </label>
            <textarea
              id={`add-to-roster-${tier.tierId}-notes`}
              name="notes"
              className="w-full border-2 border-black p-2 text-sm"
              rows={2}
            />
          </div>
        </div>
        <div className="flex items-center gap-3">
          <memberForm.Subscribe
            selector={(state) => state.values.userId === null}
            children={(noMember) => (
              <Button
                type="submit"
                size="sm"
                disabled={noMember || tier.isFull || fetcher.state !== "idle"}
              >
                {fetcher.state !== "idle" ? "Adding…" : "Add"}
              </Button>
            )}
          />
          {tier.isFull && (
            <span className="text-red-600 text-sm">Roster is full</span>
          )}
          {fetcher.state === "idle" && fetcher.data?.ok && (
            <span className="text-green-700 text-sm">Added!</span>
          )}
          {fetcher.state === "idle" && fetcher.data?.error && (
            <span className="text-red-600 text-sm">{fetcher.data.error}</span>
          )}
        </div>
      </fetcher.Form>
    </Box>
  );
}

function RosterRow({
  entry,
  showTierColumn,
  answerColumns,
  onView,
}: {
  entry: RosterEntryDisplay;
  showTierColumn: boolean;
  answerColumns: { slug: string; label: string }[];
  onView: () => void;
}) {
  const fetcher = useFetcher<{ ok: boolean }>();
  const [confirming, setConfirming] = useState(false);

  return (
    <>
      <tr className="border-b border-gray-200">
        <td className="py-2 pr-4">{entry.name}</td>
        {showTierColumn && (
          <td className="py-2 pr-4">{entry.tierName ?? "—"}</td>
        )}
        <td className="py-2 pr-4">{entry.email}</td>
        {answerColumns.map((col) => {
          const answer = entry.answers.find((a) => a.slug === col.slug);
          return (
            <td key={col.slug} className="py-2 pr-4 max-w-xs truncate">
              {answer?.value ?? "—"}
            </td>
          );
        })}
        <td className="py-2 pr-4 max-w-xs truncate">{entry.notes ?? "—"}</td>
        <td className="py-2 pr-4">{paymentStatusLabel(entry.paymentStatus)}</td>
        <td className="py-2">
          <TextButton size="xs" className="mr-3" onClick={onView}>
            View
          </TextButton>
          <TextButton
            size="xs"
            className="text-red-600"
            disabled={fetcher.state !== "idle"}
            onClick={() => setConfirming(true)}
          >
            Remove
          </TextButton>
        </td>
      </tr>
      <ConfirmDialog
        open={confirming}
        onOpenChange={(open) => !open && setConfirming(false)}
        title="Remove from roster?"
        description={
          <>
            Remove <strong>{entry.name}</strong> from this event&rsquo;s roster?
          </>
        }
        confirmLabel="Remove"
        destructive
        onConfirm={async () => {
          await fetcher.submit(
            { _action: "removeFromRoster", rosterEntryId: String(entry.id) },
            { method: "post" },
          );
        }}
      />
    </>
  );
}

type RegisterMemberTier = {
  tierId: number;
  tierName: string | null;
  /** The tier's price in cents, or null if it's free. */
  price: number | null;
  isFull: boolean;
};

/**
 * One "Manually register a member" button for the whole event, with a tier
 * selector attached when there's more than one plain RSVP tier — rather than
 * a permanently open form per tier. The form only appears once asked for.
 */
function RegisterMemberSection({ tiers }: { tiers: RegisterMemberTier[] }) {
  const [tierId, setTierId] = useState(tiers[0]?.tierId ?? null);
  const [open, setOpen] = useState(false);
  const [justRegistered, setJustRegistered] = useState(false);
  const tier = tiers.find((t) => t.tierId === tierId) ?? tiers[0];

  // Stable, so the form's "registered" effect only fires once per success.
  const handleRegistered = useCallback(() => {
    setOpen(false);
    setJustRegistered(true);
  }, []);

  if (!tier) return null;

  return (
    <div className="mb-6">
      <div className="flex flex-wrap items-center gap-3">
        {tiers.length > 1 && (
          <select
            aria-label="Registration tier"
            value={tier.tierId}
            onChange={(e) => setTierId(Number(e.target.value))}
            className="border-2 border-black p-1.5 text-sm bg-white"
          >
            {tiers.map((t) => (
              <option key={t.tierId} value={t.tierId}>
                {t.tierName}
              </option>
            ))}
          </select>
        )}
        {!open && (
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setJustRegistered(false);
              setOpen(true);
            }}
          >
            Manually register a member
          </Button>
        )}
        {justRegistered && !open && (
          <span className="text-green-700 text-sm">Registered!</span>
        )}
      </div>
      {open && (
        <div className="mt-3">
          <RegisterMemberForm
            key={tier.tierId}
            tier={tier}
            onRegistered={handleRegistered}
            onCancel={() => setOpen(false)}
          />
        </div>
      )}
    </div>
  );
}

/**
 * Registers a member for a plain RSVP tier and records what they paid outside
 * Stripe (#369) — e.g. cash handed over at the door. Same shape as
 * AddToRosterForm: a TanStack form holds just the member picker, mirrored
 * into a hidden `userId` input, and everything else is a native form field.
 */
function RegisterMemberForm({
  tier,
  onRegistered,
  onCancel,
}: {
  tier: RegisterMemberTier;
  onRegistered: () => void;
  onCancel: () => void;
}) {
  const fetcher = useFetcher<{ ok?: boolean; error?: string }>();
  const memberForm = useAppForm({
    defaultValues: { userId: null as string | null },
  });
  const formRef = useRef<HTMLFormElement>(null);
  const idPrefix = `register-member-${tier.tierId}`;

  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data?.ok) {
      memberForm.reset();
      formRef.current?.reset();
      onRegistered();
    }
  }, [fetcher.state, fetcher.data, memberForm, onRegistered]);

  return (
    <Box>
      <fetcher.Form method="post" ref={formRef}>
        <input type="hidden" name="_action" value="registerMember" />
        <input type="hidden" name="tierId" value={tier.tierId} />
        <memberForm.Subscribe
          selector={(state) => state.values.userId}
          children={(userId) => (
            <input type="hidden" name="userId" value={userId ?? ""} />
          )}
        />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
          <div className="md:col-span-2">
            <memberForm.AppField
              name="userId"
              children={(field) => (
                <field.UserPickerField label="Member account *" />
              )}
            />
          </div>
          <div>
            <label
              htmlFor={`${idPrefix}-amount`}
              className="block font-bold mb-1 text-sm"
            >
              Amount received ($)
            </label>
            <input
              id={`${idPrefix}-amount`}
              name="amount"
              type="number"
              min="0"
              step="0.01"
              defaultValue={tier.price ? (tier.price / 100).toFixed(2) : ""}
              className="w-full border-2 border-black p-2 text-sm"
            />
            <p className="text-xs text-gray-600 mt-1">
              Leave blank or 0 if nothing was paid.
            </p>
          </div>
          <div>
            <label
              htmlFor={`${idPrefix}-method`}
              className="block font-bold mb-1 text-sm"
            >
              Paid by
            </label>
            <select
              id={`${idPrefix}-method`}
              name="method"
              defaultValue="cash"
              className="w-full border-2 border-black p-2 text-sm bg-white"
            >
              <option value="cash">Cash</option>
              <option value="check">Check</option>
              <option value="other">Other</option>
            </select>
          </div>
          <div className="md:col-span-2">
            <label
              htmlFor={`${idPrefix}-notes`}
              className="block font-bold mb-1 text-sm"
            >
              Notes
            </label>
            <textarea
              id={`${idPrefix}-notes`}
              name="notes"
              className="w-full border-2 border-black p-2 text-sm"
              rows={2}
            />
          </div>
          {tier.isFull && (
            <label className="md:col-span-2 flex items-center gap-2 text-sm">
              <input type="checkbox" name="overrideCapacity" />
              Register even though it&rsquo;s full
            </label>
          )}
        </div>
        <div className="flex items-center gap-3">
          <memberForm.Subscribe
            selector={(state) => state.values.userId === null}
            children={(noMember) => (
              <Button
                type="submit"
                size="sm"
                disabled={noMember || fetcher.state !== "idle"}
              >
                {fetcher.state !== "idle" ? "Registering…" : "Register"}
              </Button>
            )}
          />
          <Button type="button" size="sm" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          {fetcher.state === "idle" && fetcher.data?.error && (
            <span className="text-red-600 text-sm">{fetcher.data.error}</span>
          )}
        </div>
      </fetcher.Form>
    </Box>
  );
}

type TierQuestion = {
  slug: string;
  label: string;
  fieldType: "text" | "textarea";
  required: boolean;
};

function RegistrantRow({
  registrant,
  fields,
  answerColumns,
}: {
  registrant: EventRegistrant;
  fields: TierQuestion[];
  answerColumns: { slug: string; label: string }[];
}) {
  const fetcher = useFetcher<{ ok?: boolean }>();
  const [confirming, setConfirming] = useState(false);
  const [editing, setEditing] = useState(false);
  const paidManually =
    registrant.paymentMethod !== null && registrant.paymentMethod !== "stripe";

  return (
    <>
      <tr className="border-b border-gray-200">
        <td className="py-2 pr-4">{registrant.name}</td>
        <td className="py-2 pr-4">{registrant.email}</td>
        {answerColumns.map((col) => {
          const answer = registrant.answers.find((a) => a.slug === col.slug);
          return (
            <td key={col.slug} className="py-2 pr-4 max-w-xs truncate">
              {answer?.value ?? "—"}
            </td>
          );
        })}
        <td className="py-2 pr-4 capitalize">{registrant.status}</td>
        <td className="py-2 pr-4">
          {registrantPaymentLabel(
            registrant.paymentStatus,
            registrant.paymentMethod,
          )}
          {paidManually && registrant.paymentAmount !== null && (
            <> {formatCents(registrant.paymentAmount)}</>
          )}
        </td>
        <td className="py-2">
          <TextButton
            size="xs"
            className="mr-3"
            onClick={() => setEditing(true)}
          >
            Edit
          </TextButton>
          <TextButton
            size="xs"
            className="text-red-600"
            disabled={fetcher.state !== "idle"}
            onClick={() => setConfirming(true)}
          >
            Cancel
          </TextButton>
        </td>
      </tr>
      <EditRegistrantDialog
        open={editing}
        onOpenChange={setEditing}
        registrant={registrant}
        fields={fields}
      />
      <ConfirmDialog
        open={confirming}
        onOpenChange={(open) => !open && setConfirming(false)}
        title="Cancel this registration?"
        description={
          <>
            Cancel <strong>{registrant.name}</strong>&rsquo;s registration? They
            will be emailed.
            {paidManually && registrant.paymentAmount !== null && (
              <>
                {" "}
                They paid {formatCents(registrant.paymentAmount)} by{" "}
                {registrant.paymentMethod}, which isn&rsquo;t refunded
                automatically &mdash; you&rsquo;ll need to hand it back
                yourself.
              </>
            )}
          </>
        }
        confirmLabel="Cancel registration"
        destructive
        onConfirm={async () => {
          await fetcher.submit(
            {
              _action: "cancelRegistration",
              registrationId: String(registrant.id),
            },
            { method: "post" },
          );
        }}
      />
    </>
  );
}

/**
 * Lets an organizer correct an attendee's registration (#369): notes, answers
 * to the tier's questions, and the payment. A payment that came through
 * Stripe is shown read-only — Stripe is the source of truth for it, and its
 * webhooks keep our record in sync — while one recorded by hand (or none
 * yet) can be edited or added.
 */
function EditRegistrantDialog({
  open,
  onOpenChange,
  registrant,
  fields,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  registrant: EventRegistrant;
  fields: TierQuestion[];
}) {
  const fetcher = useFetcher<{ ok?: boolean; error?: string }>();
  const idPrefix = `edit-registrant-${registrant.id}`;
  const stripePaid = registrant.paymentMethod === "stripe";
  const manualMethod =
    registrant.paymentMethod && registrant.paymentMethod !== "stripe"
      ? registrant.paymentMethod
      : "cash";

  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data?.ok) onOpenChange(false);
  }, [fetcher.state, fetcher.data, onOpenChange]);

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      className="w-full max-w-lg max-h-[90vh] overflow-y-auto"
    >
      <Dialog.Title className="font-serif text-xl font-bold mb-1">
        Edit registration
      </Dialog.Title>
      <Dialog.Description className="text-sm text-gray-600 mb-4">
        {registrant.name} &middot; {registrant.email}
      </Dialog.Description>
      <fetcher.Form method="post">
        <input type="hidden" name="_action" value="updateRegistration" />
        <input type="hidden" name="registrationId" value={registrant.id} />

        <div className="space-y-4 mb-4">
          {fields.map((field) => {
            const id = `${idPrefix}-${field.slug}`;
            const current =
              registrant.answers.find((a) => a.slug === field.slug)?.value ??
              "";
            return (
              <div key={field.slug}>
                <label htmlFor={id} className="block font-bold mb-1 text-sm">
                  {field.label}
                  {field.required && " *"}
                </label>
                {field.fieldType === "textarea" ? (
                  <textarea
                    id={id}
                    name={`answer:${field.slug}`}
                    defaultValue={current}
                    required={field.required}
                    rows={2}
                    className="w-full border-2 border-black p-2 text-sm"
                  />
                ) : (
                  <input
                    id={id}
                    type="text"
                    name={`answer:${field.slug}`}
                    defaultValue={current}
                    required={field.required}
                    className="w-full border-2 border-black p-2 text-sm"
                  />
                )}
              </div>
            );
          })}

          <div>
            <label
              htmlFor={`${idPrefix}-notes`}
              className="block font-bold mb-1 text-sm"
            >
              Notes
            </label>
            <textarea
              id={`${idPrefix}-notes`}
              name="notes"
              defaultValue={registrant.notes ?? ""}
              rows={2}
              className="w-full border-2 border-black p-2 text-sm"
            />
          </div>

          <fieldset className="border border-gray-400 p-3">
            <legend className="px-1 font-bold text-sm">Payment</legend>
            {stripePaid ? (
              <p className="text-sm">
                {registrantPaymentLabel(
                  registrant.paymentStatus,
                  registrant.paymentMethod,
                )}
                {registrant.paymentAmount !== null &&
                  ` \u2014 ${formatCents(registrant.paymentAmount)}`}{" "}
                through Stripe
                {registrant.stripePaymentIntentId && (
                  <>
                    {" "}
                    (<code>{registrant.stripePaymentIntentId}</code>)
                  </>
                )}
                . Stripe payments can&rsquo;t be edited here; to correct one,
                refund it in Stripe and this page will follow.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input type="hidden" name="paymentEditable" value="1" />
                <div>
                  <label
                    htmlFor={`${idPrefix}-amount`}
                    className="block font-bold mb-1 text-sm"
                  >
                    Amount received ($)
                  </label>
                  <input
                    id={`${idPrefix}-amount`}
                    name="amount"
                    type="number"
                    min="0"
                    step="0.01"
                    defaultValue={
                      registrant.paymentAmount !== null
                        ? (registrant.paymentAmount / 100).toFixed(2)
                        : ""
                    }
                    className="w-full border-2 border-black p-2 text-sm"
                  />
                </div>
                <div>
                  <label
                    htmlFor={`${idPrefix}-method`}
                    className="block font-bold mb-1 text-sm"
                  >
                    Paid by
                  </label>
                  <select
                    id={`${idPrefix}-method`}
                    name="method"
                    defaultValue={manualMethod}
                    className="w-full border-2 border-black p-2 text-sm bg-white"
                  >
                    <option value="cash">Cash</option>
                    <option value="check">Check</option>
                    <option value="other">Other</option>
                  </select>
                </div>
                <div>
                  <label
                    htmlFor={`${idPrefix}-status`}
                    className="block font-bold mb-1 text-sm"
                  >
                    Status
                  </label>
                  <select
                    id={`${idPrefix}-status`}
                    name="status"
                    defaultValue={
                      registrant.paymentStatus === "refunded"
                        ? "refunded"
                        : "succeeded"
                    }
                    className="w-full border-2 border-black p-2 text-sm bg-white"
                  >
                    <option value="succeeded">Kept</option>
                    <option value="refunded">Refunded</option>
                  </select>
                </div>
                <p className="sm:col-span-3 text-xs text-gray-600">
                  Clear the amount to remove the payment record.
                </p>
              </div>
            )}
          </fieldset>
        </div>

        <div className="flex items-center gap-3">
          <Button type="submit" size="sm" disabled={fetcher.state !== "idle"}>
            {fetcher.state !== "idle" ? "Saving\u2026" : "Save"}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          {fetcher.state === "idle" && fetcher.data?.error && (
            <span className="text-red-600 text-sm">{fetcher.data.error}</span>
          )}
        </div>
      </fetcher.Form>
    </Modal>
  );
}
