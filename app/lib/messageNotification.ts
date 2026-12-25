// Shared message shape for the new-message-notification pipeline (#199) —
// kept isomorphic (no ~/lib/db or ~/lib/env import) since both the app
// (producer, via ~/lib/messageNotifications.server.ts) and the standalone
// Lambda (app/handlers/send-new-message-notification.tsx) import this
// directly.

// Enqueued once per recipient by ~/lib/messages.server.ts right after a
// message is inserted. Deliberately just IDs, not denormalized sender
// name/body/conversation state, so the consumer always re-checks freshly at
// send time (read status, recipient activity, notification preference) —
// see the handler's own module comment for why that matters given the
// queue's delivery delay.
export type NewMessageNotificationMessage = {
  conversationId: number;
  messageId: number;
  recipientUserId: string;
};
