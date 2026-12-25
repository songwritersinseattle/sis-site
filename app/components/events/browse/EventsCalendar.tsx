import type { LocationValue } from "~/lib/events/location";
import type { loadEventsCalendar } from "~/lib/events/eventsCalendar.server";
import type { CalendarEvent } from "~/lib/events/publicEvents.server";
import { EventCard } from "~/components/events/EventCard";
import { MonthCalendarView } from "~/components/events/browse/MonthCalendarView";
import { myEventStatusBadge } from "~/lib/events/rsvpStatusBadge";

/** A month of events, on /events and the front page. */
export function EventsCalendar({
  data,
  calendarPath,
}: {
  data: Awaited<ReturnType<typeof loadEventsCalendar>>;
  /** The page it's on, which month paging stays on. */
  calendarPath: string;
}) {
  const {
    month,
    today,
    events,
    attendeeCounts,
    attendeeCapacities,
    standings,
    people,
  } = data;

  return (
    <MonthCalendarView<CalendarEvent>
      calendarPath={calendarPath}
      month={month}
      today={today}
      items={events}
      getEntry={(event) => ({
        key: String(event.eventId),
        date: event.date,
        title: event.title ?? "Event",
        startTime: event.startTime,
        categoryName: event.categoryName,
        color: event.categoryColor,
        cancelled: event.cancelled || standings[event.eventId] === "cancelled",
        going: !event.cancelled && standings[event.eventId] === "confirmed",
        status: standings[event.eventId]
          ? myEventStatusBadge(event.cancelled, standings[event.eventId])
          : undefined,
      })}
      renderItem={(event) => (
        <EventCard
          standing={standings[event.eventId]}
          eventCancelled={event.cancelled}
          isOnline={event.isOnline}
          eventId={event.eventId}
          date={event.date}
          title={event.title ?? "Event"}
          location={event.location as LocationValue}
          startTime={event.startTime}
          attendeeCount={attendeeCounts[event.eventId] ?? 0}
          attendeeCapacity={attendeeCapacities[event.eventId] ?? null}
          categoryName={event.categoryName}
          categoryColor={event.categoryColor}
          imageUrl={event.imageUrl}
          people={people[event.eventId]}
        />
      )}
    />
  );
}
