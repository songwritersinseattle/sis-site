import type { InferSelectModel } from "drizzle-orm";
import type { events, registrationTierFields } from "~/lib/db/schema";
import {
  tierApplicationFormOptions,
  type SeriesWithAvailability,
} from "~/lib/events/tierApplicationForm";
import { useAppForm } from "~/lib/form-contexts";

export type FlatOption = {
  seriesId: string;
  seriesName: string;
  originalDate: string;
  date: string;
  isFull: boolean;
  isPotentiallyFull: boolean;
  performerCapacity: number | null;
  performerTierFields: InferSelectModel<typeof registrationTierFields>[];
  startTime: string | null;
  endTime: string | null;
  venueLabel: string;
  /** The banner this date shows. */
  bannerUrl: string | null;
  event?: Omit<
    InferSelectModel<typeof events>,
    "onlineUrl" | "onlineInstructions"
  >;
};

export type { SeriesWithAvailability };

function _inferTierApplicationFormType() {
  return useAppForm(tierApplicationFormOptions);
}
export type TierApplicationFormInstance = ReturnType<
  typeof _inferTierApplicationFormType
>;
