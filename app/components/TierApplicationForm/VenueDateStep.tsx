import { useState } from "react";
import type { InferSelectModel } from "drizzle-orm";
import { Button } from "~/components/ui/Button";
import { EventCalendar } from "~/components/events/EventCalendar";
import { LabeledField, RadioInput } from "~/components/forms/Forms";
import SeriesInfoBox from "~/components/events/SeriesInfoBox";
import { mergeSeriesAndEvent } from "~/lib/events/effectiveEventInfo";
import type { categoryFields } from "~/lib/db/schema";
import type { SeriesWithAvailability } from "~/lib/events/tierApplicationForm";
import { formatEventDate, formatEventTime } from "~/lib/dateFormat";
import type { FlatOption } from "./options";

type Props = {
  flatOptions: FlatOption[];
  dateOptionMap: Map<string, FlatOption[]>;
  dateOptions: Date[];
  fullDateObjects: Date[];
  potentiallyFullDateObjects: Date[];
  endMonth: Date;
  selectedDate: string | null;
  selectedIdx: number | null;
  selectedOption: FlatOption | null;
  selectedSeries: SeriesWithAvailability | null;
  seriesCategoryFields?: InferSelectModel<typeof categoryFields>[];
  onDaySelect: (day: Date | undefined) => void;
  onVenueSelect: (idx: number) => void;
  onContinue: () => void;
};

export function VenueDateStep({
  flatOptions,
  dateOptionMap,
  dateOptions,
  fullDateObjects,
  potentiallyFullDateObjects,
  endMonth,
  selectedDate,
  selectedIdx,
  selectedOption,
  selectedSeries,
  seriesCategoryFields = [],
  onDaySelect,
  onVenueSelect,
  onContinue,
}: Props) {
  // Captured once so render stays pure.
  const [today] = useState(() => new Date());

  function renderTooltip(options: FlatOption[]) {
    return options.map((o) => {
      const start = o.startTime ? formatEventTime(o.startTime) : null;
      const end = o.endTime ? formatEventTime(o.endTime) : null;
      const timeRange = start ? (end ? `${start} – ${end}` : start) : null;
      return (
        <div key={o.seriesId}>
          <strong>{o.seriesName}</strong>
          <p>{formatEventDate(o.date)}</p>
          {timeRange && <p>{timeRange}</p>}
          {o.isFull && <p className="text-gray-500 font-medium">Roster full</p>}
          {o.isPotentiallyFull && (
            <p className="text-amber-600 font-medium">Spots may be limited</p>
          )}
          {!o.isFull && !o.isPotentiallyFull && (
            <p className="text-green-600 font-medium">Spots available</p>
          )}
        </div>
      );
    });
  }

  return (
    <>
      <LabeledField
        name="venueDate"
        label={<h3 className="text-2xl font-bold">Choose a date and venue</h3>}
        input={
          <div>
            <EventCalendar
              itemsByDate={dateOptionMap}
              renderTooltip={renderTooltip}
              selected={selectedDate}
              onDaySelect={onDaySelect}
              startMonth={today}
              endMonth={endMonth}
              modifiers={{
                available: dateOptions,
                full: fullDateObjects,
                potentiallyFull: potentiallyFullDateObjects,
              }}
              modifiersClassNames={{
                available: "rdp-available",
                full: "rdp-full",
                potentiallyFull: "rdp-potentially-full",
              }}
            />

            {selectedDate &&
              (dateOptionMap.get(selectedDate)?.length ?? 0) > 1 && (
                <div className="mt-3 border-t border-gray-200 pt-3">
                  <p className="font-bold mb-2">
                    Multiple venues on {formatEventDate(selectedDate)} — choose
                    one:
                  </p>
                  <ul className="list-none p-0">
                    {dateOptionMap.get(selectedDate)!.map((opt) => {
                      const idx = flatOptions.indexOf(opt);
                      return (
                        <li key={idx}>
                          <RadioInput
                            name="venue"
                            value={String(idx)}
                            checked={selectedIdx === idx}
                            onChange={() => onVenueSelect(idx)}
                            label={opt.venueLabel}
                          />
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
          </div>
        }
      />

      {selectedOption?.isFull && (
        <div className="bg-red-200 border border-almost-black w-full p-4 mb-6">
          <strong>This date's roster is full.</strong> Please choose a different
          date if possible.
        </div>
      )}

      {selectedOption?.isPotentiallyFull && (
        <div className="bg-yellow-100 border border-almost-black w-full p-4 mb-6">
          <strong>Spots on this date may be limited.</strong> There are pending
          requests that could fill the remaining slots. We process requests
          first-come, first-served. You're welcome to submit, but consider
          choosing a different date if one is available.
        </div>
      )}

      {selectedSeries && (
        <div className="mb-6">
          <SeriesInfoBox
            event={mergeSeriesAndEvent(selectedSeries, selectedOption?.event)}
            imageUrl={selectedOption?.bannerUrl ?? selectedSeries.bannerUrl}
            seriesCategoryFields={seriesCategoryFields}
            performerCapacity={selectedOption?.performerCapacity ?? null}
          />
        </div>
      )}

      <Button
        type="button"
        disabled={selectedOption === null}
        onClick={onContinue}
      >
        Continue
      </Button>
    </>
  );
}
