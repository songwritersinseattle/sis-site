import type { loadEventCards } from "~/lib/events/eventCards.server";
import type { LocationValue } from "~/lib/events/location";
import { EventCard } from "./EventCard";

export type EventCardData = Awaited<ReturnType<typeof loadEventCards>>;

export function EventCardList({
  rows,
  banners,
  attendeeCounts,
  attendeeCapacities,
  standings,
  people,
  rosterStatuses,
}: EventCardData) {
  return (
    <div className="space-y-3">
      {rows.map(
        ({ event, isOnline, cancelled, categoryName, categoryColor }) => (
          <EventCard
            isOnline={isOnline}
            key={event.eventId}
            eventId={event.eventId}
            date={event.date}
            title={event.title ?? "Event"}
            location={event.location as LocationValue}
            startTime={event.startTime}
            attendeeCount={attendeeCounts[event.eventId] ?? 0}
            attendeeCapacity={attendeeCapacities[event.eventId] ?? null}
            categoryName={categoryName}
            categoryColor={categoryColor}
            imageUrl={banners[event.eventId] ?? null}
            standing={standings[event.eventId]}
            eventCancelled={cancelled}
            people={people[event.eventId]}
            rosterStatus={rosterStatuses[event.eventId]}
          />
        ),
      )}
    </div>
  );
}
