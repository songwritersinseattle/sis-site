import { eventLocalSchedule } from "~/lib/events/eventTime";
import type { InferSelectModel } from "drizzle-orm";
import { useState } from "react";
import type { categoryFields } from "~/lib/db/schema";
import { type SeriesWithAvailability } from "~/lib/events/tierApplicationForm";
import { type FlatOption } from "./options";
import { useTierApplicationForm } from "./useTierApplicationForm";
import { VenueDateStep } from "./VenueDateStep";
import { toDateStr, toLocalDate } from "~/components/events/EventCalendar";
import { ApplicantDetailsStep } from "./ApplicantDetailsStep";

export type TierApplicationFormProps = {
  seriesList: SeriesWithAvailability[];
  seriesCategoryFields?: InferSelectModel<typeof categoryFields>[];
  userId: string | null;
};

// The calendar only offers dates that already have an event row, so `event`
// is always present here; "" would fail the server's event lookup.
function eventIdOf(option: FlatOption) {
  return option.event ? String(option.event.id) : "";
}

export default function TierApplicationForm({
  seriesList,
  seriesCategoryFields = [],
  userId,
}: TierApplicationFormProps) {
  const flatOptions: FlatOption[] = seriesList
    .flatMap((s) =>
      s.upcomingDates.map(
        ({
          originalDate,
          date,
          isFull,
          isPotentiallyFull,
          performerCapacity,
          performerTierFields,
          bannerUrl,
          event,
        }) => {
          const fullnessLabel = isFull
            ? "ROSTER FULL"
            : isPotentiallyFull
              ? "Roster possibly full"
              : null;
          return {
            seriesId: String(s.id),
            seriesName: s.name,
            originalDate,
            date,
            isFull,
            isPotentiallyFull,
            performerCapacity,
            performerTierFields,
            bannerUrl,
            // The event's own times; the series' only when no event row exists.
            startTime: event
              ? eventLocalSchedule(event).startTime
              : s.startTime,
            endTime: event ? eventLocalSchedule(event).endTime : s.endTime,
            venueLabel: [s.name, fullnessLabel].filter(Boolean).join(" – "),
            event,
          };
        },
      ),
    )
    .sort((a, b) => a.date.localeCompare(b.date));

  const dateOptionMap = new Map<string, FlatOption[]>();
  for (const opt of flatOptions) {
    const list = dateOptionMap.get(opt.date) ?? [];
    list.push(opt);
    dateOptionMap.set(opt.date, list);
  }

  const dateOptions = [...dateOptionMap.keys()].map(toLocalDate);
  const fullDateObjects = flatOptions
    .filter((o) => o.isFull)
    .map((o) => toLocalDate(o.date));
  const potentiallyFullDateObjects = flatOptions
    .filter((o) => o.isPotentiallyFull)
    .map((o) => toLocalDate(o.date));
  // Captured once so render stays pure.
  const [now] = useState(() => new Date());
  const endMonth =
    flatOptions.length > 0
      ? toLocalDate(flatOptions[flatOptions.length - 1].date)
      : now;

  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [step, setStep] = useState<1 | 2>(1);

  const selectedOption = selectedIdx !== null ? flatOptions[selectedIdx] : null;
  const selectedSeries = selectedOption
    ? (seriesList.find((s) => String(s.id) === selectedOption.seriesId) ?? null)
    : null;

  // Which tier a new application submits — this flow has no tier picker of
  // its own, so it applies to whichever series' performer tier is selected
  // (#171's SeriesWithAvailability.performerTierId, resolved once by the
  // loader rather than the server action guessing it). Recomputed on every
  // render since the selection can change; empty until a series is picked.
  const { form, formErrors } = useTierApplicationForm(
    undefined,
    selectedSeries?.performerTierId != null
      ? { tierId: String(selectedSeries.performerTierId) }
      : {},
  );

  function handleDaySelect(day: Date | undefined) {
    if (!day) return;
    const dateStr = toDateStr(day);
    const options = dateOptionMap.get(dateStr);
    if (!options?.length) return;
    setSelectedDate(dateStr);
    if (options.length === 1) {
      const idx = flatOptions.indexOf(options[0]);
      setSelectedIdx(idx);
      form.setFieldValue("eventId", eventIdOf(options[0]));
    } else {
      setSelectedIdx(null);
      form.setFieldValue("eventId", "");
    }
  }

  function handleVenueSelect(idx: number) {
    setSelectedIdx(idx);
    const opt = flatOptions[idx];
    form.setFieldValue("eventId", eventIdOf(opt));
  }

  return (
    <form.AppForm>
      <form.Form method="post" noValidate>
        {step === 1 && (
          <VenueDateStep
            flatOptions={flatOptions}
            dateOptionMap={dateOptionMap}
            dateOptions={dateOptions}
            fullDateObjects={fullDateObjects}
            potentiallyFullDateObjects={potentiallyFullDateObjects}
            endMonth={endMonth}
            selectedDate={selectedDate}
            selectedIdx={selectedIdx}
            selectedOption={selectedOption}
            selectedSeries={selectedSeries}
            seriesCategoryFields={seriesCategoryFields}
            onDaySelect={handleDaySelect}
            onVenueSelect={handleVenueSelect}
            onContinue={() => setStep(2)}
          />
        )}

        {step === 2 && selectedOption && selectedSeries && (
          <ApplicantDetailsStep
            form={form}
            selectedOption={selectedOption}
            selectedSeries={selectedSeries}
            seriesCategoryFields={seriesCategoryFields}
            userId={userId}
            formErrors={formErrors}
            onChangeSelection={() => setStep(1)}
          />
        )}
      </form.Form>
    </form.AppForm>
  );
}
