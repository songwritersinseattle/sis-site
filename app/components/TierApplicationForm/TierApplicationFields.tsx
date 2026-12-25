import type { InferSelectModel } from "drizzle-orm";
import { FieldInputs } from "~/components/forms/FieldInputs";
import type { registrationTierFields } from "~/lib/db/schema";
import type { TierApplicationFormInstance } from "./options";

type Props = {
  form: TierApplicationFormInstance;
  fields: InferSelectModel<typeof registrationTierFields>[];
  formErrors: string[];
};

/**
 * The applicant-facing questions for a tier, shared by both the multi-series
 * calendar flow (ArtistDetailsStep, which adds a venue/date summary
 * above these) and the single-event apply form (EventApplyForm, which
 * renders just this). Database-driven per tier (registrationTierFields)
 * rather than a fixed field set — even what to call the applicant and how
 * to reach them is admin-configurable.
 */
export function TierApplicationFields({ form, fields, formErrors }: Props) {
  return (
    <>
      <form.AppField
        name="answers"
        children={(field) => (
          <FieldInputs
            fields={fields}
            value={field.state.value}
            onChange={field.handleChange}
          />
        )}
      />

      {formErrors.map((err, i) => (
        <div
          key={i}
          className="bg-red-200 border border-almost-black w-full p-4 mb-6"
        >
          {err}
        </div>
      ))}

      <form.SubmitButton submittingContent="Submitting...">
        Submit
      </form.SubmitButton>
    </>
  );
}
