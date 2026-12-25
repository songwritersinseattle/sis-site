import { useCallback, type ReactNode } from "react";
import { DayPicker, type DayButtonProps } from "react-day-picker";
import { Tooltip } from "radix-ui";
import "react-day-picker/src/style.css";

export function toLocalDate(dateStr: string): Date {
  const [year, month, day] = dateStr.split("-").map(Number);
  return new Date(year, month - 1, day);
}

export function toDateStr(date: Date): string {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

type Props<T> = {
  itemsByDate: Map<string, T[]>;
  renderTooltip: (items: T[], dateStr: string) => ReactNode;
  selected?: string | null;
  onDaySelect?: (day: Date | undefined) => void;
  startMonth?: Date;
  endMonth?: Date;
  numberOfMonths?: number;
  modifiers?: Record<string, Date[]>;
  modifiersClassNames?: Record<string, string>;
  /** Defaults to disabling any date with no entry in `itemsByDate`. */
  disabled?: (day: Date) => boolean;
};

/**
 * A `react-day-picker` calendar where days with entries in `itemsByDate` show
 * a hover tooltip (via `renderTooltip`), for picking a date (the showcase
 * request form). To browse events, use `MonthGrid`.
 */
export function EventCalendar<T>({
  itemsByDate,
  renderTooltip,
  selected,
  onDaySelect,
  startMonth,
  endMonth,
  numberOfMonths = 2,
  modifiers,
  modifiersClassNames,
  disabled,
}: Props<T>) {
  const CustomDayButton = useCallback(
    ({ day, modifiers: _modifiers, ...buttonProps }: DayButtonProps) => {
      const items = day.outside
        ? []
        : (itemsByDate.get(toDateStr(day.date)) ?? []);
      const button = <button {...buttonProps} />;
      if (!items.length) return button;
      return (
        <Tooltip.Root>
          <Tooltip.Trigger asChild>{button}</Tooltip.Trigger>
          <Tooltip.Portal>
            <Tooltip.Content
              className="bg-white border-2 border-almost-black px-3 py-2 text-sm shadow-md z-50"
              sideOffset={5}
            >
              {renderTooltip(items, toDateStr(day.date))}
              <Tooltip.Arrow className="fill-almost-black" />
            </Tooltip.Content>
          </Tooltip.Portal>
        </Tooltip.Root>
      );
    },
    [itemsByDate, renderTooltip],
  );

  return (
    <Tooltip.Provider delayDuration={200}>
      <DayPicker
        mode="single"
        numberOfMonths={numberOfMonths}
        pagedNavigation
        selected={selected ? toLocalDate(selected) : undefined}
        onSelect={onDaySelect}
        startMonth={startMonth}
        endMonth={endMonth}
        disabled={disabled ?? ((day) => !itemsByDate.has(toDateStr(day)))}
        modifiers={modifiers}
        modifiersClassNames={modifiersClassNames}
        components={{ DayButton: CustomDayButton }}
      />
    </Tooltip.Provider>
  );
}
