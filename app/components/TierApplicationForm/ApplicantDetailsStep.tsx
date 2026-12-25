import type { InferSelectModel } from "drizzle-orm";
import SeriesInfoBox from "~/components/events/SeriesInfoBox";
import { mergeSeriesAndEvent } from "~/lib/events/effectiveEventInfo";
import type { categoryFields } from "~/lib/db/schema";
import type { SeriesWithAvailability } from "~/lib/events/tierApplicationForm";
import { formatEventDate } from "~/lib/dateFormat";
import type { FlatOption, TierApplicationFormInstance } from "./options";
import { TierApplicationFields } from "./TierApplicationFields";
import { LabeledField } from "../forms/Forms";
import { TextButton } from "~/components/ui/TextButton";

type Props = {
  form: TierApplicationFormInstance;
  selectedOption: FlatOption;
  selectedSeries: SeriesWithAvailability;
  seriesCategoryFields?: InferSelectModel<typeof categoryFields>[];
  userId: string | null;
  formErrors: string[];
  onChangeSelection: () => void;
};

export function ApplicantDetailsStep({
  form,
  selectedOption,
  selectedSeries,
  seriesCategoryFields = [],
  userId,
  formErrors,
  onChangeSelection,
}: Props) {
  return (
    <>
      <div className="mb-6">
        <TextButton size="sm" className="mb-2" onClick={onChangeSelection}>
          ← Back
        </TextButton>
        <div className="mb-4">
          <SeriesInfoBox
            event={mergeSeriesAndEvent(selectedSeries, selectedOption.event)}
            imageUrl={selectedOption.bannerUrl}
            seriesCategoryFields={seriesCategoryFields}
            performerCapacity={selectedOption.performerCapacity}
          />
        </div>
        <LabeledField
          label="Selected Date"
          name="selectedDate"
          input={
            <p className="text-gray-700">
              {formatEventDate(selectedOption.date)}
            </p>
          }
        />
      </div>

      {userId ? (
        <TierApplicationFields
          form={form}
          fields={selectedOption.performerTierFields}
          formErrors={formErrors}
        />
      ) : (
        <a
          href={`/login?redirect=${encodeURIComponent("/showcases")}`}
          className="inline-block border-2 border-black bg-black text-white px-6 py-2 font-bold hover:bg-gray-800 transition-colors"
        >
          Log in to apply
        </a>
      )}
    </>
  );
}
