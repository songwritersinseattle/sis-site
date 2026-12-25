import { todayInZone } from "~/lib/dateFormat";
import { useId, useState } from "react";
import type { ReactNode } from "react";
import { useFetcher } from "react-router";
import { Tabs } from "radix-ui";
import { Button } from "~/components/ui/Button";
import { ConfirmDialog } from "~/components/ui/ConfirmDialog";
import { TabTrigger } from "~/components/ui/TabTrigger";
import { TextLink } from "~/components/ui/TextLink";
import { TextButton } from "~/components/ui/TextButton";
import { eventLocalSchedule } from "~/lib/events/eventTime";
import { upcomingScheduleWithOrphans } from "~/lib/events/schedule";
import type { events } from "~/lib/db/schema";

type Props = {
  series: { rrule: string | null; timeZone: string };
  events: (typeof events.$inferSelect)[];
  rosterCounts: Record<string, number>;
  effectiveMaxByDate: Record<string, number | null>;
};

type EventRow = {
  originalDate: string;
  date: string;
  status: "scheduled" | "cancelled" | "rescheduled";
  eventId: number | null;
};

function EventsTable({
  events,
  hiddenEventIds,
  actionsLabel = "Actions",
  renderActions,
}: {
  events: EventRow[];
  // Events not yet published (#226) — flagged beside their status, since
  // "Scheduled" alone reads as if the public can already see them.
  hiddenEventIds: Set<number>;
  actionsLabel?: string;
  renderActions?: (evt: EventRow) => ReactNode;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b-2 border-black text-left">
            <th className="pb-2 pr-4">Date</th>
            <th className="pb-2 pr-4">Status</th>
            {renderActions && <th className="pb-2">{actionsLabel}</th>}
          </tr>
        </thead>
        <tbody>
          {events.map((evt) => (
            <tr key={evt.originalDate} className="border-b border-gray-200">
              <td className="py-2 pr-4">
                {evt.status === "cancelled" ? (
                  <s className="text-gray-400">{evt.originalDate}</s>
                ) : evt.status === "rescheduled" ? (
                  <>
                    <s className="text-gray-400 mr-2">{evt.originalDate}</s>
                    {evt.date}
                  </>
                ) : (
                  evt.date
                )}
              </td>
              <td className="py-2 pr-4">
                {evt.status === "cancelled" ? (
                  <span className="text-red-600">Cancelled</span>
                ) : evt.status === "rescheduled" ? (
                  <span className="text-yellow-700">Rescheduled</span>
                ) : (
                  <span className="text-green-700">Scheduled</span>
                )}
                {evt.eventId !== null && hiddenEventIds.has(evt.eventId) && (
                  <span className="ml-2 text-gray-600 font-medium">
                    · Hidden
                  </span>
                )}
              </td>
              {renderActions && <td className="py-2">{renderActions(evt)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function UpcomingEventsSection({
  series,
  events,
  rosterCounts,
  effectiveMaxByDate,
}: Props) {
  const fetcher = useFetcher<{ ok: boolean }>();

  const [cancelTarget, setCancelTarget] = useState<string | null>(null);
  const [rescheduleTarget, setRescheduleTarget] = useState<string | null>(null);
  const [newDateInput, setNewDateInput] = useState("");
  const [manualEventDate, setManualEventDate] = useState("");
  const manualEventDateId = useId();

  const today = todayInZone(series.timeZone);
  const upcomingEvents = upcomingScheduleWithOrphans(
    series.rrule,
    events,
    today,
    undefined,
    series.timeZone,
  );

  const hiddenEventIds = new Set(
    events.filter((e) => !e.isPublic).map((e) => e.id),
  );

  const pastEvents = events
    .map((e) => ({ ...e, date: eventLocalSchedule(e).date }))
    .filter((e) => e.date < today)
    .map((e) => ({
      originalDate: e.originalDate,
      date: e.date,
      status: e.status,
      eventId: e.id,
    }))
    .sort((a, b) => b.date.localeCompare(a.date));

  function rosterLink(eventId: number, originalDate: string) {
    return (
      <TextLink to={`/events/${eventId}/manage`} size="xs">
        Roster ({rosterCounts[originalDate] ?? 0}
        {(effectiveMaxByDate[originalDate] ?? null) !== null
          ? `/${effectiveMaxByDate[originalDate]}`
          : ""}
        )
      </TextLink>
    );
  }

  return (
    <div>
      <h3 className="font-serif text-xl font-bold mb-4">Events</h3>
      <div className="flex items-end gap-3 mb-4">
        <div>
          <label
            htmlFor={manualEventDateId}
            className="block text-xs font-medium mb-1"
          >
            Add one-off event
          </label>
          <input
            id={manualEventDateId}
            type="date"
            value={manualEventDate}
            onChange={(e) => setManualEventDate(e.target.value)}
            className="border-2 border-black px-2 py-1 text-sm"
          />
        </div>
        <Button
          type="button"
          className="text-sm"
          disabled={!manualEventDate}
          onClick={() =>
            fetcher.submit(
              { _action: "createEvent", originalDate: manualEventDate },
              { method: "post" },
            )
          }
        >
          Add Event
        </Button>
      </div>
      <Tabs.Root defaultValue="upcoming">
        <Tabs.List className="flex gap-0 border-b-2 border-black mb-4">
          <TabTrigger value="upcoming">
            Upcoming ({upcomingEvents.length})
          </TabTrigger>
          <TabTrigger value="past">Past ({pastEvents.length})</TabTrigger>
        </Tabs.List>

        <Tabs.Content value="upcoming">
          {upcomingEvents.length === 0 ? (
            <p className="text-gray-500">No upcoming events.</p>
          ) : (
            <EventsTable
              events={upcomingEvents}
              hiddenEventIds={hiddenEventIds}
              renderActions={(evt) => (
                <span className="flex items-center gap-3">
                  {rescheduleTarget === evt.originalDate ? (
                    <>
                      <input
                        type="date"
                        value={newDateInput}
                        onChange={(e) => setNewDateInput(e.target.value)}
                        className="border-2 border-black px-2 py-1 text-xs"
                      />
                      <Button
                        type="button"
                        className="text-xs py-1 px-3"
                        disabled={!newDateInput}
                        onClick={() => {
                          fetcher.submit(
                            {
                              _action: "rescheduleEvent",
                              originalDate: evt.originalDate,
                              newDate: newDateInput,
                            },
                            { method: "post" },
                          );
                          setRescheduleTarget(null);
                          setNewDateInput("");
                        }}
                      >
                        Save
                      </Button>
                      <TextButton
                        size="xs"
                        onClick={() => {
                          setRescheduleTarget(null);
                          setNewDateInput("");
                        }}
                      >
                        Cancel
                      </TextButton>
                    </>
                  ) : evt.status === "cancelled" ? (
                    <TextButton
                      size="xs"
                      className="text-green-700"
                      onClick={() =>
                        fetcher.submit(
                          {
                            _action: "uncancelEvent",
                            originalDate: evt.originalDate,
                          },
                          { method: "post" },
                        )
                      }
                    >
                      Uncancel
                    </TextButton>
                  ) : (
                    <>
                      {evt.eventId !== null ? (
                        rosterLink(evt.eventId, evt.originalDate)
                      ) : (
                        <TextButton
                          size="xs"
                          onClick={() =>
                            fetcher.submit(
                              {
                                _action: "createEvent",
                                originalDate: evt.originalDate,
                              },
                              { method: "post" },
                            )
                          }
                        >
                          Create Event
                        </TextButton>
                      )}
                      <TextButton
                        size="xs"
                        onClick={() => {
                          setRescheduleTarget(evt.originalDate);
                          setNewDateInput(evt.date);
                        }}
                      >
                        Reschedule
                      </TextButton>
                      <TextButton
                        size="xs"
                        className="text-red-600"
                        onClick={() => setCancelTarget(evt.originalDate)}
                      >
                        Cancel
                      </TextButton>
                    </>
                  )}
                </span>
              )}
            />
          )}
        </Tabs.Content>

        <Tabs.Content value="past">
          {pastEvents.length === 0 ? (
            <p className="text-gray-500">No past events.</p>
          ) : (
            <EventsTable
              events={pastEvents}
              hiddenEventIds={hiddenEventIds}
              actionsLabel="Roster"
              renderActions={(evt) =>
                evt.status !== "cancelled" && evt.eventId !== null
                  ? rosterLink(evt.eventId, evt.originalDate)
                  : null
              }
            />
          )}
        </Tabs.Content>
      </Tabs.Root>

      <ConfirmDialog
        open={cancelTarget !== null}
        onOpenChange={(open) => !open && setCancelTarget(null)}
        title="Cancel this event?"
        description={
          <>
            Are you sure you want to cancel the event on{" "}
            <strong>{cancelTarget}</strong>?
          </>
        }
        confirmLabel="Cancel Event"
        destructive
        onConfirm={async () => {
          await fetcher.submit(
            { _action: "cancelEvent", originalDate: cancelTarget! },
            { method: "post" },
          );
        }}
      />
    </div>
  );
}
