import { useEffect, useId, useState } from "react";
import { Dialog } from "radix-ui";
import { Cross1Icon } from "@radix-ui/react-icons";
import { useFetcher } from "react-router";
import { Button } from "~/components/ui/Button";
import { SelectInput } from "~/components/forms/Forms";
import { DialogField } from "~/components/SeriesAdmin/DialogField";
import { Markdown } from "~/components/ui/Markdown";
import { Modal } from "~/components/ui/Modal";
import { TextAnchor } from "~/components/ui/TextAnchor";
import { TextButton } from "~/components/ui/TextButton";
import type { RegistrationRequestDisplay } from "~/lib/events/display";
import type { ReassignmentTarget } from "~/lib/events/requestReassignment.server";
import { useWhenChanged } from "~/lib/hooks/useWhenChanged";

/**
 * `isFull` disables Approve when the request's own tier is at capacity —
 * only meaningful in a single-event view where "this tier, this event" has
 * one clear capacity. Series/cross-event views leave it at the default
 * false, same as the buttons this dialog replaced.
 */
export function ApplicationDetailDialog({
  req,
  onOpenChange,
  isFull = false,
  canReview,
}: {
  req: RegistrationRequestDisplay | null;
  onOpenChange: (open: boolean) => void;
  isFull?: boolean;
  // Distinct from event-management access — a host of a review-restricted
  // category can reach this dialog without holding it (#181).
  canReview: boolean;
}) {
  const fetcher = useFetcher<{ ok?: boolean; error?: string }>();
  const [error, setError] = useState<string | null>(null);
  const reassignSelectId = useId();

  // A pending application against a series-backed event can move to another
  // occurrence of that series (#271) — loaded lazily behind the "Move to a
  // different date" toggle (openReassign) rather than by every RequestsTable
  // caller's own loader, since only this dialog ever needs it, and only once
  // a host actually asks for it. `null` covers both "not loaded yet" and
  // "not part of a series," which read the same to the UI: nothing to offer.
  // Keyed by request because one dialog instance shows many of them, and each
  // must start without the last one's dates.
  const targetsKey = useId();
  const targetsFetcher = useFetcher<{ targets: ReassignmentTarget[] | null }>({
    key: `${targetsKey}-${req?.id}`,
  });
  const [reassignOpen, setReassignOpen] = useState(false);
  const [reassignTarget, setReassignTarget] = useState("");
  const canReassign = canReview && req?.status === "pending";

  useWhenChanged(req?.id, () => {
    setError(null);
    setReassignOpen(false);
    setReassignTarget("");
  });

  function openReassign() {
    setReassignOpen(true);
    // Loaded lazily behind the "Move to a different date" toggle, not on
    // every dialog open — most opens are just to Approve/Reject, and this
    // hits the DB for capacity on every candidate date (#271 follow-up).
    if (req && targetsFetcher.state === "idle" && !targetsFetcher.data) {
      targetsFetcher.load(
        `/api/registration-request-reassignment-targets?requestId=${req.id}`,
      );
    }
  }

  const result = fetcher.state === "idle" ? fetcher.data : undefined;

  useWhenChanged(result, (settled) => {
    if (settled?.error) setError(settled.error);
  });

  useEffect(() => {
    if (result && !result.error) onOpenChange(false);
    // onOpenChange is a fresh closure each render; only fetcher completion
    // should trigger this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);

  function submit(action: "approveRequest" | "rejectRequest") {
    if (!req) return;
    setError(null);
    void fetcher.submit(
      { _action: action, requestId: String(req.id) },
      { method: "post" },
    );
  }

  function submitReassign() {
    if (!req || !reassignTarget) return;
    setError(null);
    void fetcher.submit(
      {
        _action: "reassignRequest",
        requestId: String(req.id),
        targetEventId: reassignTarget,
      },
      { method: "post" },
    );
  }

  const canApprove =
    canReview && (req?.status === "pending" || req?.status === "rejected");
  const canReject =
    canReview && (req?.status === "pending" || req?.status === "accepted");
  const reassignTargets = targetsFetcher.data?.targets ?? [];

  return (
    <Modal
      open={req !== null}
      onOpenChange={(open) => !open && onOpenChange(false)}
      className="w-full max-w-lg max-h-[85vh] overflow-y-auto"
    >
      {req && (
        <>
          <Dialog.Close
            aria-label="Close"
            className="absolute top-4 right-4 hover:cursor-pointer"
          >
            <Cross1Icon className="w-5 h-5" />
          </Dialog.Close>
          <Dialog.Title className="font-serif text-xl font-bold">
            {req.name}
          </Dialog.Title>
          <Dialog.Description className="text-sm text-gray-500 mb-4">
            {req.tierName ?? "Application"}
            {req.eventLabel ? ` — ${req.eventLabel}` : ""}
          </Dialog.Description>
          <dl className="space-y-3 text-sm mb-6">
            <DialogField label="Email" value={req.email} />
            {req.url && (
              <DialogField
                label="URL"
                value={
                  <TextAnchor
                    href={req.url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {req.url}
                  </TextAnchor>
                }
              />
            )}
            <DialogField label="Preferred date" value={req.preferredDate} />
            {req.answers.map((answer) => (
              <DialogField
                key={answer.slug}
                label={answer.label}
                value={answer.value ?? "—"}
              />
            ))}
            {req.pastPerformances && (
              <DialogField
                label="Past performances"
                value={
                  req.pastPerformances.length === 0 ? (
                    "None found"
                  ) : (
                    <ul className="space-y-1">
                      {req.pastPerformances.map((perf) => (
                        <li key={perf.registrationId}>
                          {perf.eventLabel}
                          {perf.tierName ? ` (${perf.tierName})` : ""}
                        </li>
                      ))}
                    </ul>
                  )
                }
              />
            )}
            {req.applicantProfile === null ? (
              <DialogField
                label="Site profile"
                value={
                  <span className="text-gray-500 italic">
                    No linked account
                  </span>
                }
              />
            ) : (
              req.applicantProfile && (
                <>
                  <DialogField
                    label="Photo"
                    value={
                      req.applicantProfile.image ? (
                        <img
                          src={req.applicantProfile.image}
                          alt={req.name}
                          className="w-24 h-24 object-cover border-2 border-black"
                        />
                      ) : (
                        <span className="text-gray-500 italic">No photo</span>
                      )
                    }
                  />
                  <DialogField
                    label="Bio"
                    value={
                      req.applicantProfile.bio ? (
                        <Markdown content={req.applicantProfile.bio} />
                      ) : (
                        <span className="text-gray-500 italic">
                          No bio provided
                        </span>
                      )
                    }
                  />
                </>
              )
            )}
          </dl>
          {canReassign && (
            <div className="mb-4">
              {!reassignOpen ? (
                <TextButton size="sm" onClick={openReassign}>
                  Move to a different date
                </TextButton>
              ) : targetsFetcher.state !== "idle" || !targetsFetcher.data ? (
                <p className="text-sm text-gray-500">Loading dates…</p>
              ) : reassignTargets.length === 0 ? (
                <p className="text-sm text-gray-500">
                  No other dates to move to.
                </p>
              ) : (
                <div className="flex items-end gap-3">
                  <label htmlFor={reassignSelectId} className="text-sm">
                    <span className="block font-medium mb-1">
                      Move to a different date
                    </span>
                    <SelectInput
                      id={reassignSelectId}
                      value={reassignTarget}
                      onChange={(e) => setReassignTarget(e.target.value)}
                      options={[
                        { value: "", label: "Choose a date…" },
                        ...reassignTargets.map((target) => ({
                          value: String(target.eventId),
                          label: target.isFull
                            ? `${target.date} (Full)`
                            : target.date,
                        })),
                      ]}
                    />
                  </label>
                  <Button
                    type="button"
                    className="text-sm"
                    disabled={!reassignTarget || fetcher.state !== "idle"}
                    onClick={submitReassign}
                  >
                    Move
                  </Button>
                </div>
              )}
            </div>
          )}
          {error && <p className="text-red-600 text-sm mb-4">{error}</p>}
          {isFull && canApprove && (
            <p className="text-yellow-700 text-sm mb-4">
              This tier is full — approving is disabled until a slot opens up.
            </p>
          )}
          {(canReject || canApprove) && (
            <div className="flex justify-end gap-3">
              {canReject && (
                <Button
                  type="button"
                  className="bg-red-600 hover:bg-red-800"
                  disabled={fetcher.state !== "idle"}
                  onClick={() => submit("rejectRequest")}
                >
                  Reject
                </Button>
              )}
              {canApprove && (
                <Button
                  type="button"
                  disabled={isFull || fetcher.state !== "idle"}
                  onClick={() => submit("approveRequest")}
                >
                  Approve
                </Button>
              )}
            </div>
          )}
        </>
      )}
    </Modal>
  );
}
