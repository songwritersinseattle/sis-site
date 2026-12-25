// Shared message shapes for the two-stage new-event-announcement pipeline
// (#66) — kept isomorphic (no ~/lib/db or ~/lib/env import) since both the
// app (producer of AnnounceEventTriggerMessage, via
// ~/lib/events/announceEvent.server.ts) and the standalone drizzle/
// Lambdas (drizzle/announce-event.ts, drizzle/send-new-event-notification.tsx)
// import these directly.

// Enqueued once, by events/manage.tsx's announceEvent action, when a host/
// admin clicks "Announce this event". Consumed by
// drizzle/announce-event.ts, which determines the current newEvent-opted-in
// membership and fans out one NewEventNotificationMessage per member.
export type AnnounceEventTriggerMessage = {
  eventId: number;
};

// Enqueued once per opted-in member by drizzle/announce-event.ts.
// Consumed by drizzle/send-new-event-notification.tsx, which sends exactly
// one email. Deliberately just IDs, not denormalized name/email/event-
// title, so the consumer always sends with fresh data rather than
// whatever was true when it was enqueued.
export type NewEventNotificationMessage = {
  eventId: number;
  userId: string;
};
