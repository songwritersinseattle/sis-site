import { CheckIcon, Cross2Icon } from "@radix-ui/react-icons";
import clsx from "clsx";
import { Popover } from "radix-ui";
import { useState, type ReactNode } from "react";
import { contrastingTextColor, isLightColor } from "~/lib/color";
import {
  formatCompactEventTime,
  formatEventDate,
  formatEventTime,
} from "~/lib/dateFormat";
import { monthOfDate, weeksOfMonth } from "~/lib/events/calendarMonth";
import type { StatusBadge } from "~/lib/events/rsvpStatusBadge";

/** One thing on the calendar. */
export type CalendarEntry = {
  key: string;
  /** "YYYY-MM-DD" */
  date: string;
  title: string;
  startTime: string | null;
  categoryName: string | null | undefined;
  /** The event category's color. */
  color: string | null | undefined;
  cancelled?: boolean;
  /** The viewer's own standing for the event, where the calendar knows it. */
  status?: StatusBadge;
  /** The viewer has a confirmed place, and the event is still on. */
  going?: boolean;
};

/** An entry plus the card its chip pops open. */
export type GridEntry = CalendarEntry & { card: ReactNode };

/** How many events a day names before the rest collapse into "+N more". */
const MAX_CHIPS = 3;
const DEFAULT_COLOR = "#6b7280";
const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

/**
 * The popover over the calendar: a card for each event, with an arrow back to
 * what opened the popover.
 */
function EventPopoverContent({
  entries,
  label,
  side,
}: {
  entries: GridEntry[];
  label: string;
  side: "right" | "bottom";
}) {
  return (
    <Popover.Portal>
      <Popover.Content
        side={side}
        align={side === "right" ? "start" : "center"}
        sideOffset={2}
        arrowPadding={8}
        collisionPadding={8}
        aria-label={label}
        // The cards keep their titles clear of the close button floating over
        // them, and their images are inset from the box's edges.
        className="z-50 w-[28rem] max-w-[calc(100vw-1rem)] bg-white shadow-lg [&_[data-card-row]]:p-2 [&_[data-card-body]]:py-2 [&_h3]:pr-6"
      >
        {/* Drawn pointing down; Radix turns it toward the trigger. It starts
            2px up to open a gap in the popover's border. */}
        <Popover.Arrow asChild width={20} height={10}>
          <svg className="overflow-visible">
            <polygon points="0,-2 20,-2 20,-1 10,9 0,-1" fill="white" />
            <path
              d="M0,-1 L10,9 L20,-1"
              fill="none"
              stroke="black"
              strokeWidth={2}
            />
          </svg>
        </Popover.Arrow>
        <Popover.Close
          aria-label="Close"
          className="absolute top-1.5 right-1.5 z-10 inline-flex size-7 cursor-pointer items-center justify-center rounded bg-white/80 hover:bg-gray-200"
        >
          <Cross2Icon />
        </Popover.Close>
        {/* One bordered box with a line between events, so a busy day reads as
            a single popover. It scrolls, keeping the arrow outside what's
            clipped. */}
        <div className="max-h-(--radix-popover-content-available-height) divide-y-2 divide-black overflow-y-auto border-2 border-black [&>div>:first-child]:border-0">
          {entries.map((entry) => (
            <div key={entry.key}>{entry.card}</div>
          ))}
        </div>
      </Popover.Content>
    </Popover.Portal>
  );
}

function EventChip({ entry }: { entry: GridEntry }) {
  const [open, setOpen] = useState(false);
  const color = entry.color ?? DEFAULT_COLOR;
  // The chip whose popover is open swaps its two colors.
  const [background, foreground] = open
    ? [contrastingTextColor(color), color]
    : [color, contrastingTextColor(color)];
  const time = entry.startTime ? formatEventTime(entry.startTime) : null;

  const chip = (
    <button
      type="button"
      title={[entry.title, time, entry.categoryName, entry.status?.text]
        .filter(Boolean)
        .join(" · ")}
      className={clsx(
        "block w-full cursor-pointer rounded border px-1 py-0.5 text-left text-xs leading-tight",
        entry.cancelled && "line-through",
      )}
      style={{
        backgroundColor: background,
        color: foreground,
        // Light category colors need an outline to stand out from the page;
        // a selected chip keeps its category's color as the outline.
        borderColor: !open && isLightColor(color) ? "#9ca3af" : color,
      }}
    >
      {(entry.startTime || entry.categoryName) && (
        <>
          <span className="flex items-center justify-between gap-1">
            {entry.startTime && (
              <span className="font-bold">
                {formatCompactEventTime(entry.startTime)}
              </span>
            )}{" "}
            {entry.categoryName && (
              // Inverted from the chip, so it stays as readable as the title.
              <span
                className="min-w-0 truncate rounded-sm px-1 text-[0.625rem] font-semibold"
                style={{ backgroundColor: foreground, color: background }}
              >
                {entry.categoryName}
              </span>
            )}
          </span>
          <span className="my-0.5 block border-t border-current opacity-50" />
        </>
      )}
      <span className="line-clamp-2 break-words">{entry.title}</span>
      {entry.status && (
        <span className="mt-0.5 block">
          {/* On white so the status colors read on any category's color, and
              inline-block so a cancelled chip's strike-through skips it. */}
          <span
            className={clsx(
              "inline-block rounded-sm bg-white px-1 text-[0.625rem]",
              entry.status.className,
            )}
          >
            {entry.status.text}
          </span>
        </span>
      )}
    </button>
  );

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>{chip}</Popover.Trigger>
      <EventPopoverContent entries={[entry]} label={entry.title} side="right" />
    </Popover.Root>
  );
}

/** A button that pops open all of a day's events. */
function DayPopover({
  entries,
  label,
  side,
  onOpenChange,
  children,
}: {
  entries: GridEntry[];
  label: string;
  side: "right" | "bottom";
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  return (
    <Popover.Root onOpenChange={onOpenChange}>
      <Popover.Trigger asChild>{children}</Popover.Trigger>
      <EventPopoverContent
        entries={entries}
        label={`Events on ${label}`}
        side={side}
      />
    </Popover.Root>
  );
}

function DayCell({
  date,
  entries,
  isToday,
  isOutsideMonth,
}: {
  date: string;
  entries: GridEntry[];
  isToday: boolean;
  /** A neighboring month's day, filling out the first or last week. */
  isOutsideMonth: boolean;
}) {
  const [popoverOpen, setPopoverOpen] = useState(false);
  const dayNumber = Number(date.slice(8));
  const countLabel = `${entries.length} ${entries.length === 1 ? "event" : "events"}`;
  const label = formatEventDate(date, { year: false, weekday: false });
  const numberClassName = clsx(
    "inline-flex size-7 items-center justify-center rounded-full text-sm",
    isToday && "bg-almost-black font-bold text-white",
  );
  const hidden = entries.length - MAX_CHIPS;
  const isGoing = entries.some((entry) => entry.going);

  return (
    <td
      aria-current={isToday ? "date" : undefined}
      className={clsx(
        "h-14 border border-gray-300 p-0.5 align-top md:h-28 md:p-1",
        isOutsideMonth && "bg-gray-200",
        popoverOpen && (isOutsideMonth ? "bg-gray-300" : "bg-gray-200"),
      )}
    >
      {isOutsideMonth && <span className="sr-only">Outside this month</span>}
      {entries.length === 0 ? (
        <span className="flex">
          <span className={clsx(numberClassName, "text-gray-500")}>
            {dayNumber}
          </span>
        </span>
      ) : (
        <>
          {/* Narrow screens can't fit names, so the whole day is a button
              that pops open all of its events. */}
          <DayPopover
            entries={entries}
            label={label}
            side="bottom"
            onOpenChange={setPopoverOpen}
          >
            <button
              type="button"
              aria-label={[
                label,
                countLabel,
                isGoing && "you're going",
                "show details",
              ]
                .filter(Boolean)
                .join(", ")}
              className="relative flex min-h-12 w-full cursor-pointer flex-col items-start gap-1 md:hidden"
            >
              <span className={clsx(numberClassName, "font-bold underline")}>
                {dayNumber}
              </span>
              {isGoing && (
                <CheckIcon
                  aria-hidden
                  className="absolute top-1.5 right-0 size-4 stroke-current text-green-700"
                />
              )}
              <span className="flex flex-wrap gap-0.5 px-1">
                {entries.slice(0, MAX_CHIPS).map((entry) => (
                  <span
                    key={entry.key}
                    className="size-2 rounded-full border border-gray-500"
                    style={{
                      backgroundColor: entry.color ?? DEFAULT_COLOR,
                    }}
                  />
                ))}
                {hidden > 0 && (
                  <span className="text-[0.625rem] leading-2">+{hidden}</span>
                )}
              </span>
            </button>
          </DayPopover>
          {/* Wider screens name the events, and the day number or "+N more"
              pops open the whole day. */}
          <DayPopover
            entries={entries}
            label={label}
            side="right"
            onOpenChange={setPopoverOpen}
          >
            <button
              type="button"
              aria-label={`${label}, ${countLabel}`}
              className="hidden cursor-pointer md:block"
            >
              <span className={clsx(numberClassName, "font-bold underline")}>
                {dayNumber}
              </span>
            </button>
          </DayPopover>
          <ul className="m-0 hidden list-none space-y-1 p-0 md:block">
            {entries.slice(0, MAX_CHIPS).map((entry) => (
              <li key={entry.key}>
                <EventChip entry={entry} />
              </li>
            ))}
          </ul>
          {hidden > 0 && (
            <DayPopover
              entries={entries}
              label={label}
              side="right"
              onOpenChange={setPopoverOpen}
            >
              <button
                type="button"
                aria-label={`${hidden} more on ${label}`}
                className="mt-1 hidden cursor-pointer text-xs font-semibold underline md:block"
              >
                +{hidden} more
              </button>
            </DayPopover>
          )}
        </>
      )}
    </td>
  );
}

/**
 * A month of events laid out as a calendar, naming each day's events. A plain
 * table of buttons, so keyboard and screen reader users get the
 * browser's own behavior for both.
 */
export function MonthGrid({
  month,
  today,
  entriesByDate,
  labelledBy,
}: {
  /** "YYYY-MM" */
  month: string;
  /** "YYYY-MM-DD" */
  today: string;
  entriesByDate: Map<string, GridEntry[]>;
  /** The id of the heading that names the month. */
  labelledBy: string;
}) {
  return (
    <table
      aria-labelledby={labelledBy}
      className="w-full table-fixed border-collapse"
    >
      <thead>
        <tr>
          {WEEKDAYS.map((weekday) => (
            <th
              key={weekday}
              scope="col"
              abbr={weekday}
              className="py-1 text-sm font-semibold text-gray-600"
            >
              {weekday.slice(0, 3)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {weeksOfMonth(month).map((week, weekIndex) => (
          <tr key={weekIndex}>
            {week.map((date) => (
              <DayCell
                key={date}
                date={date}
                entries={entriesByDate.get(date) ?? []}
                isToday={date === today}
                isOutsideMonth={monthOfDate(date) !== month}
              />
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
