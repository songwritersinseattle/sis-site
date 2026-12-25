import { useState } from "react";
import { useFetcher } from "react-router";
import type { InferSelectModel } from "drizzle-orm";
import { ConfirmDialog } from "~/components/ui/ConfirmDialog";
import { TextButton } from "~/components/ui/TextButton";
import EventApplyForm from "~/components/TierApplicationForm/EventApplyForm";
import type { registrationTierFields } from "~/lib/db/schema";
import type { RegistrationRequestDisplay } from "~/lib/events/display";

type Props = {
  request: RegistrationRequestDisplay;
  eventId: number;
  /** The tier's database-driven application questions, for editing. */
  fields: InferSelectModel<typeof registrationTierFields>[];
  // Whether this application's tier is priced, and if so, whether a card is
  // already on file to be charged automatically if a host accepts it
  // (#171, mirroring the waitlist's #156/#158 card-setup retry offer). Both
  // undefined for a free tier — no card is ever needed.
  tierIsPriced?: boolean;
  hasPaymentMethod?: boolean;
  // Owned by the parent (events/detail.tsx), like RsvpButton's
  // cardSetupFetcher — a successful submit needs to open the shared
  // card-setup dialog, so the parent reads cardSetupFetcher.data itself;
  // this component only submits to it and reads .state for the button's
  // disabled/loading treatment.
  cardSetupFetcher?: ReturnType<typeof useFetcher>;
};

export function PendingApplicationPanel({
  request,
  eventId,
  fields,
  tierIsPriced,
  hasPaymentMethod,
  cardSetupFetcher,
}: Props) {
  const [editing, setEditing] = useState(false);
  const withdrawFetcher = useFetcher();
  const [withdrawConfirming, setWithdrawConfirming] = useState(false);

  if (editing) {
    return (
      <EventApplyForm
        eventId={eventId}
        fields={fields}
        existingRequest={request}
        onCancel={() => setEditing(false)}
        onSuccess={() => setEditing(false)}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="bg-yellow-100 border border-almost-black w-full p-4">
        <strong>Your application is pending review.</strong> We'll be in touch
        once the host has had a chance to review it.
      </div>

      <dl className="text-sm space-y-1">
        <div>
          <dt className="inline font-semibold">Name: </dt>
          <dd className="inline">{request.name}</dd>
        </div>
        {request.url && (
          <div>
            <dt className="inline font-semibold">Web site: </dt>
            <dd className="inline">{request.url}</dd>
          </div>
        )}
        <div>
          <dt className="inline font-semibold">Email: </dt>
          <dd className="inline">{request.email}</dd>
        </div>
        {request.answers
          .filter((a) => a.value)
          .map((a) => (
            <div key={a.slug}>
              <dt className="inline font-semibold">{a.label}: </dt>
              <dd className="inline">{a.value}</dd>
            </div>
          ))}
      </dl>

      {tierIsPriced &&
        (hasPaymentMethod ? (
          <p className="text-sm text-gray-600">
            ✓ Card on file — you&rsquo;ll be charged automatically if your
            application is accepted
          </p>
        ) : (
          <TextButton
            size="sm"
            className="text-left w-fit"
            disabled={cardSetupFetcher?.state !== "idle"}
            onClick={() =>
              cardSetupFetcher?.submit(
                {
                  _action: "startApplicationCardSetup",
                  requestId: String(request.id),
                },
                { method: "post" },
              )
            }
          >
            Add a payment method to hold your spot
          </TextButton>
        ))}

      <div className="flex items-center gap-4">
        <TextButton size="sm" onClick={() => setEditing(true)}>
          Edit application
        </TextButton>
        <TextButton
          size="sm"
          className="text-red-600"
          disabled={withdrawFetcher.state !== "idle"}
          onClick={() => setWithdrawConfirming(true)}
        >
          Withdraw application
        </TextButton>
      </div>

      <ConfirmDialog
        open={withdrawConfirming}
        onOpenChange={(open) => !open && setWithdrawConfirming(false)}
        title="Withdraw your application?"
        description="Are you sure you want to withdraw your application to perform at this event?"
        confirmLabel="Withdraw application"
        destructive
        onConfirm={async () => {
          await withdrawFetcher.submit(
            { _action: "withdrawRequest", requestId: String(request.id) },
            { method: "post" },
          );
        }}
      />
    </div>
  );
}
