// Shared message shape for the Listmonk mailing-list sync queue (#58 cold-
// start follow-up) — kept isomorphic (no ~/lib/db or ~/lib/env import) since
// both the app (producer, via ~/lib/listmonk.server.ts) and the standalone
// Lambda (consumer, app/handlers/sync-listmonk-subscriber.ts) import it
// directly. Same pattern as ~/lib/events/eventAnnouncement.ts.

// Enqueued by ~/lib/listmonk.server.ts's enqueueListmonkSync whenever a
// member's profile or mailing-list preference changes. Consumed by
// app/handlers/sync-listmonk-subscriber.ts, which does the actual Listmonk
// API calls — deliberately not done inline in the request path, since
// Listmonk's own cold start can take 25s+ (see that handler's module
// comment), comfortably past this app's own Lambda timeout.
export type ListmonkSyncMessage = {
  email: string;
  name: string;
  mailingListOptIn: boolean;
};
