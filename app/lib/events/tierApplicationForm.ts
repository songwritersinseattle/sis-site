import { formOptions } from "@tanstack/react-form";
import type { InferSelectModel } from "drizzle-orm";
import z from "zod";
import type {
  events,
  eventSeries,
  registrationTierFields,
} from "~/lib/db/schema";
import { jsonOrEmptyCodec } from "~/lib/zod-utils";

/**
 * Schema and form options for the tier-application ("apply to perform")
 * flow. Lives in lib —
 * not in the form component — because the server action
 * (tierApplicationAction.server.ts) validates against the same schema.
 *
 * The applicant-facing questions themselves (what to call them, how to
 * reach them, anything else) are entirely database-driven per tier
 * (registrationTierFields), not fixed fields here — `answers` carries
 * whatever the applied tier's fields collect, the same
 * JSON-codec'd-into-one-form-field shape eventInfoFormSchema's
 * `customFields` already uses for categoryFields.
 */
export const tierApplicationFormSchema = z.object({
  answers: jsonOrEmptyCodec(z.record(z.string(), z.string().nullable())),
  // The event being applied to, by id. Both flows (the multi-series
  // calendar picker and a single event's apply section) only ever offer
  // events that already exist, so they submit the id directly.
  eventId: z.string().default(""),
});

export const tierApplicationFormOptions = formOptions({
  defaultValues: {
    answers: {},
    eventId: "",
  } as z.infer<typeof tierApplicationFormSchema>,
});

/** One requestable occurrence, annotated with roster availability. */
export type UpcomingDate = {
  originalDate: string;
  date: string;
  isFull: boolean;
  isPotentiallyFull: boolean;
  /**
   * The performer capacity that applies to *this date* — an event-level
   * override where there is one, otherwise the series default. Null means
   * unlimited (or that the series has no performer tier).
   */
  performerCapacity: number | null;
  /**
   * This date's own copy of the performer tier's application fields (#178)
   * — each event gets its own copy at materialization time, so a one-off
   * date can ask different questions than the rest of the series. Empty
   * when there's no performer tier, or the date has no materialized event
   * yet.
   */
  performerTierFields: InferSelectModel<typeof registrationTierFields>[];
  /** The banner this date shows: its event's own, else the series'. */
  bannerUrl: string | null;
  event?: Omit<
    InferSelectModel<typeof events>,
    "onlineUrl" | "onlineInstructions"
  >;
};

/**
 * A series with its availability-annotated upcoming dates — the return
 * type of attachAvailability. Defined here (isomorphic) rather than in
 * seriesAvailability.server.ts so client components can import the type
 * without touching a .server module.
 */
export type SeriesWithAvailability = Omit<
  InferSelectModel<typeof eventSeries>,
  "onlineUrl" | "onlineInstructions"
> & {
  /** Null when the series' category has no performer tier configured. */
  performerTierId: number | null;
  /** The series' own banner. */
  bannerUrl: string | null;
  upcomingDates: UpcomingDate[];
};
