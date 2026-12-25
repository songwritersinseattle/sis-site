import { useEffect, useRef, useState } from "react";
import { Form, useFetcher } from "react-router";
import { Dialog } from "radix-ui";
import { Cross1Icon } from "@radix-ui/react-icons";
import { Button } from "~/components/ui/Button";
import { ConfirmDialog } from "~/components/ui/ConfirmDialog";
import {
  FieldInputs,
  type FieldDefinition,
} from "~/components/forms/FieldInputs";
import { Modal } from "~/components/ui/Modal";
import { TextButton } from "~/components/ui/TextButton";
import { useWhenChanged } from "~/lib/hooks/useWhenChanged";

type Props = {
  eventId: number;
  tierId: number;
  userId: string | null;
  // The tier's database-driven questions (#174) — empty when none are
  // configured, in which case this renders its plain instant-submit/cancel
  // UI exactly as before the answer-collection step existed.
  fields: FieldDefinition[];
  existingRegistration: {
    id: number;
    status: string;
    hasPaymentMethod: boolean;
    // Raw (unfiltered by field role) answers, for seeding the "edit RSVP"
    // form — {} when the tier has no fields.
    answers: Record<string, string | null>;
  } | null;
  attendeeCapacity: number | null;
  attendeeCount: number;
  // Whether this tier is priced — a waitlisted registration on a priced
  // tier needs a card on file to be charged automatically on promotion
  // (#156/#158), so the waitlist status line offers to add one.
  tierIsPriced: boolean;
  // Owned by the parent (EventDetail), not this component — a successful
  // submit needs to open the shared checkout/card-setup dialog, so the
  // parent reads cardSetupFetcher.data itself; this component only submits
  // to it and reads .state for the button's disabled/loading treatment.
  cardSetupFetcher: ReturnType<typeof useFetcher>;
};

// The two "you already have an active registration" states (confirmed and
// waitlisted) render the identical shape — a status line, a cancel button,
// and a confirm dialog — differing only in this copy.
const ACTIVE_STATUS_CONFIG = {
  confirmed: {
    statusText: "✓ You're going!",
    statusClassName: "text-green-700 font-medium",
    cancelLabel: "Cancel RSVP",
    manageLabel: "Edit RSVP",
    dialogTitle: "Cancel your RSVP?",
    dialogDescription:
      "Are you sure you want to cancel your RSVP for this event?",
  },
  waitlisted: {
    statusText: "You're on the waitlist",
    statusClassName: "text-yellow-700 font-medium",
    cancelLabel: "Leave waitlist",
    manageLabel: "Edit waitlist spot",
    dialogTitle: "Leave the waitlist?",
    dialogDescription:
      "Are you sure you want to leave the waitlist for this event?",
  },
} as const;

type ActiveStatusConfig =
  (typeof ACTIVE_STATUS_CONFIG)[keyof typeof ACTIVE_STATUS_CONFIG];

/**
 * The "already registered" dialog for a tier with fields configured (#174)
 * — combines editing the answers collected at RSVP time with the same
 * cancel/leave-waitlist action the plain text link offers when a tier has
 * no fields. One Dialog.Root with two views (rather than nesting a second
 * Dialog.Root for the cancel confirmation) to avoid the focus-trap/overlay
 * stacking issues two simultaneously-open Radix dialogs would raise.
 */
function RsvpDetailsDialog({
  open,
  onOpenChange,
  fields,
  initialAnswers,
  registrationId,
  config,
  cancelFetcher,
  onCancelled,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  fields: FieldDefinition[];
  initialAnswers: Record<string, string | null>;
  registrationId: number;
  config: ActiveStatusConfig;
  cancelFetcher: ReturnType<typeof useFetcher>;
  onCancelled: () => void;
}) {
  const [answers, setAnswers] = useState(initialAnswers);
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const updateFetcher = useFetcher<{
    error?: string;
    updatedRsvpAnswers?: boolean;
  }>();

  // Re-seed from the latest saved answers, and drop back to the edit view,
  // each time the dialog is (re)opened.
  useWhenChanged(open, (isOpen) => {
    if (isOpen) {
      setAnswers(initialAnswers);
      setConfirmingCancel(false);
    }
  });

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      className="w-full max-w-md max-h-[85vh] overflow-y-auto"
    >
      <Dialog.Close
        aria-label="Close"
        className="absolute top-4 right-4 hover:cursor-pointer"
      >
        <Cross1Icon className="w-5 h-5" />
      </Dialog.Close>

      {confirmingCancel ? (
        <>
          <Dialog.Title className="font-serif text-xl font-bold mb-2">
            {config.dialogTitle}
          </Dialog.Title>
          <Dialog.Description className="text-gray-600 mb-6">
            {config.dialogDescription}
          </Dialog.Description>
          <div className="flex justify-end gap-3">
            <button
              type="button"
              className="px-6 py-2 rounded-full border-2 border-black hover:bg-gray-100"
              onClick={() => setConfirmingCancel(false)}
            >
              Back
            </button>
            <Button
              type="button"
              className="bg-red-600 hover:bg-red-800"
              disabled={cancelFetcher.state !== "idle"}
              onClick={async () => {
                await cancelFetcher.submit(
                  {
                    _action: "cancelRsvp",
                    registrationId: String(registrationId),
                  },
                  { method: "post" },
                );
                onOpenChange(false);
                onCancelled();
              }}
            >
              {config.cancelLabel}
            </Button>
          </div>
        </>
      ) : (
        <>
          <Dialog.Title className="font-serif text-xl font-bold mb-1">
            Edit your RSVP
          </Dialog.Title>
          <Dialog.Description className="text-sm text-gray-500 mb-4">
            Update the answers you gave when you registered.
          </Dialog.Description>
          <FieldInputs fields={fields} value={answers} onChange={setAnswers} />
          {updateFetcher.data?.error && (
            <div className="bg-red-200 border border-almost-black w-full p-4 mt-4">
              {updateFetcher.data.error}
            </div>
          )}
          <div className="flex items-center justify-between mt-6">
            <TextButton
              size="sm"
              className="text-red-600"
              onClick={() => setConfirmingCancel(true)}
            >
              {config.cancelLabel}
            </TextButton>
            <div className="flex items-center gap-3">
              {updateFetcher.data?.updatedRsvpAnswers && (
                <span className="text-sm text-green-700">Saved</span>
              )}
              <Button
                type="button"
                disabled={updateFetcher.state !== "idle"}
                onClick={() =>
                  updateFetcher.submit(
                    {
                      _action: "updateRsvpAnswers",
                      registrationId: String(registrationId),
                      answers: JSON.stringify(answers),
                    },
                    { method: "post" },
                  )
                }
              >
                Save
              </Button>
            </div>
          </div>
        </>
      )}
    </Modal>
  );
}

export function RsvpButton({
  eventId,
  tierId,
  userId,
  fields,
  existingRegistration,
  attendeeCapacity,
  attendeeCount,
  tierIsPriced,
  cardSetupFetcher,
}: Props) {
  const cancelFetcher = useFetcher();
  const [cancelConfirming, setCancelConfirming] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [showJoinForm, setShowJoinForm] = useState(false);
  const [joinAnswers, setJoinAnswers] = useState<Record<string, string | null>>(
    {},
  );

  const isFull = attendeeCapacity !== null && attendeeCount >= attendeeCapacity;
  const joinLabel = isFull ? "Join Waitlist" : "RSVP";

  // "awaiting_payment" counts as active too — an unresolved hold (its
  // checkout was never finished, or its 15-minute expiry hasn't been swept
  // yet, see docs/capacity-holds-design.md) still occupies the partial
  // unique index on (event, tier, user), so treating it as "no
  // registration" here would let a fresh RSVP attempt collide with it and
  // throw. Rendered separately below (no cancel/edit dialog wired for it),
  // not folded into ACTIVE_STATUS_CONFIG's confirmed/waitlisted shape.
  const activeStatus =
    existingRegistration?.status === "confirmed" ||
    existingRegistration?.status === "waitlisted" ||
    existingRegistration?.status === "awaiting_payment"
      ? existingRegistration.status
      : null;

  // A priced tier with nothing to fill out has no reason to make someone
  // click "RSVP" just to reveal the payment form on the very next screen —
  // submit as soon as this mounts (i.e. as soon as the dialog opens) and
  // skip straight to it. Scoped to "space available": a full tier instead
  // joins the waitlist, which doesn't lead to a payment form immediately
  // (just a "you're on the waitlist, add a card" status), so there's no
  // second click to skip there.
  const autoSubmitFormRef = useRef<HTMLFormElement>(null);
  const shouldAutoSubmit =
    !!userId && !activeStatus && fields.length === 0 && tierIsPriced && !isFull;
  useEffect(() => {
    if (shouldAutoSubmit) {
      autoSubmitFormRef.current?.requestSubmit();
    }
    // Only on mount — this component remounts each time the RSVP dialog
    // opens, which is exactly the one moment this should fire.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!userId) {
    return (
      <a
        href={`/login?redirect=${encodeURIComponent(`/events/${eventId}`)}`}
        className="inline-block border-2 border-black bg-black text-white px-6 py-2 font-bold hover:bg-gray-800 transition-colors"
      >
        Log in to RSVP
      </a>
    );
  }

  if (activeStatus === "awaiting_payment") {
    return (
      <span className="text-gray-600 font-medium">Payment processing…</span>
    );
  }

  if (activeStatus) {
    const config = ACTIVE_STATUS_CONFIG[activeStatus];
    // See the tierIsPriced prop's own comment above for why — offer to add
    // a card, or confirm one's already saved, alongside the usual
    // status/cancel row.
    const showCardStatus = activeStatus === "waitlisted" && tierIsPriced;
    const hasFields = fields.length > 0;
    return (
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-3">
          <span className={config.statusClassName}>{config.statusText}</span>
          <TextButton
            size="sm"
            className="text-red-600"
            disabled={cancelFetcher.state !== "idle"}
            onClick={() =>
              hasFields ? setDetailsOpen(true) : setCancelConfirming(true)
            }
          >
            {hasFields ? config.manageLabel : config.cancelLabel}
          </TextButton>
        </div>
        {showCardStatus &&
          (existingRegistration!.hasPaymentMethod ? (
            <span className="text-sm text-gray-600">
              ✓ Card on file — you&rsquo;ll be charged automatically if a spot
              opens up
            </span>
          ) : (
            <TextButton
              size="sm"
              className="text-left w-fit"
              disabled={cardSetupFetcher.state !== "idle"}
              onClick={() =>
                cardSetupFetcher.submit(
                  {
                    _action: "startWaitlistCardSetup",
                    registrationId: String(existingRegistration!.id),
                  },
                  { method: "post" },
                )
              }
            >
              Add a payment method to hold your spot
            </TextButton>
          ))}
        {hasFields ? (
          <RsvpDetailsDialog
            open={detailsOpen}
            onOpenChange={setDetailsOpen}
            fields={fields}
            initialAnswers={existingRegistration!.answers}
            registrationId={existingRegistration!.id}
            config={config}
            cancelFetcher={cancelFetcher}
            onCancelled={() => setDetailsOpen(false)}
          />
        ) : (
          <ConfirmDialog
            open={cancelConfirming}
            onOpenChange={(open) => !open && setCancelConfirming(false)}
            title={config.dialogTitle}
            description={config.dialogDescription}
            confirmLabel={config.cancelLabel}
            destructive
            onConfirm={async () => {
              await cancelFetcher.submit(
                {
                  _action: "cancelRsvp",
                  registrationId: String(existingRegistration!.id),
                },
                { method: "post" },
              );
            }}
          />
        )}
      </div>
    );
  }

  if (fields.length === 0) {
    return (
      <Form method="post" ref={autoSubmitFormRef}>
        <input type="hidden" name="_action" value="rsvp" />
        <input type="hidden" name="tierId" value={tierId} />
        <Button type="submit">
          {shouldAutoSubmit ? "Preparing checkout…" : joinLabel}
        </Button>
      </Form>
    );
  }

  if (!showJoinForm) {
    return (
      <Button type="button" onClick={() => setShowJoinForm(true)}>
        {joinLabel}
      </Button>
    );
  }

  return (
    <Form method="post" className="flex flex-col gap-4 max-w-md">
      <input type="hidden" name="_action" value="rsvp" />
      <input type="hidden" name="tierId" value={tierId} />
      <input type="hidden" name="answers" value={JSON.stringify(joinAnswers)} />
      <FieldInputs
        fields={fields}
        value={joinAnswers}
        onChange={setJoinAnswers}
      />
      <div className="flex items-center gap-4">
        <Button type="submit">{joinLabel}</Button>
        <TextButton size="sm" onClick={() => setShowJoinForm(false)}>
          Cancel
        </TextButton>
      </div>
    </Form>
  );
}
