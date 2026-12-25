import { useEffect } from "react";
import type { InferSelectModel } from "drizzle-orm";
import type { registrationTierFields } from "~/lib/db/schema";
import { tierApplicationFormOptions } from "~/lib/events/tierApplicationForm";
import { useTierApplicationForm } from "./useTierApplicationForm";
import { TierApplicationFields } from "./TierApplicationFields";
import type { RegistrationRequestDisplay } from "~/lib/events/display";
import { TextButton } from "~/components/ui/TextButton";

type Props = {
  /** The event to apply to. Works for standalone events (no series) too. */
  eventId: number;
  /** The tier's database-driven application questions, in configured order. */
  fields: InferSelectModel<typeof registrationTierFields>[];
  /**
   * Which approval-required tier to apply to (#171) — required for a new
   * application so the server doesn't have to guess which one; omitted
   * when editing, since an existing request's tier is already fixed.
   */
  tierId?: number;
  /** When editing an existing pending application, rather than creating a new one. */
  existingRequest?: RegistrationRequestDisplay | null;
  onCancel?: () => void;
  /** Called once an edit to `existingRequest` has been saved successfully. */
  onSuccess?: () => void;
};

/**
 * Apply-to-perform form for a single, already-known event — skips the
 * calendar/venue-picker step used by TierApplicationForm since the event is
 * already fixed by the page this renders on.
 */
export default function EventApplyForm({
  eventId,
  fields,
  tierId,
  existingRequest,
  onCancel,
  onSuccess,
}: Props) {
  const { form, formErrors, actionData } = useTierApplicationForm(
    existingRequest
      ? {
          answers: existingRequest.rawAnswers,
          eventId: String(eventId),
        }
      : {
          ...tierApplicationFormOptions.defaultValues,
          eventId: String(eventId),
        },
    existingRequest
      ? { requestId: String(existingRequest.id) }
      : tierId !== undefined
        ? { tierId: String(tierId) }
        : {},
  );

  useEffect(() => {
    if (actionData?.ok) onSuccess?.();
  }, [actionData, onSuccess]);

  return (
    <form.AppForm>
      <form.Form method="post" noValidate>
        <TierApplicationFields
          form={form}
          fields={fields}
          formErrors={formErrors}
        />
        {onCancel && (
          <TextButton size="sm" className="ml-4" onClick={onCancel}>
            Cancel
          </TextButton>
        )}
      </form.Form>
    </form.AppForm>
  );
}
