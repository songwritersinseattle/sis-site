// Registry of every notification type a user can turn on or off, and whether
// each defaults to enabled. ~/lib/notifications.server only ever stores a
// row when a user's choice diverges from defaultEnabled, so adding a new
// type here — on or off by default — doesn't require backfilling existing
// users. Kept isomorphic (no ~/lib/db import) so the label text can be
// rendered directly in a preferences form on the client.
//
// Each `label` is just the fragment after "Email me when" — the
// NotificationPreferencesForm checkbox group supplies that lead-in once as
// its own fieldset legend, rather than every checkbox repeating it.

export const NOTIFICATION_TYPES = {
  // Site-wide, not tied to an event the member hosts/attends — defaults to
  // off, unlike every other type below, since it's an opt-in per the
  // Milestone 4 description (#65).
  newEvent: {
    label: "a new event is posted",
    defaultEnabled: false,
  },
  hostRsvp: {
    label: "someone RSVPs for events I host",
    defaultEnabled: true,
  },
  hostCancellation: {
    label: "someone cancels their RSVP for events I host",
    defaultEnabled: true,
  },
  hostWaitlistPromotion: {
    label: "someone is promoted from the waitlist for events I host",
    defaultEnabled: true,
  },
  hostApplicationSubmitted: {
    label: "someone applies to a tier for events I host",
    defaultEnabled: true,
  },
  hostApplicationDecided: {
    label: "an application is approved or rejected for events I host",
    defaultEnabled: true,
  },
  hostApplicationWithdrawn: {
    label: "someone withdraws an accepted application for events I host",
    defaultEnabled: true,
  },
  hostComment: {
    label: "someone comments on an event I host",
    defaultEnabled: true,
  },
  eventComment: {
    label: "someone comments on an event I'm attending",
    defaultEnabled: true,
  },
  commentReply: {
    label: "someone replies to a comment thread I've participated in",
    defaultEnabled: true,
  },
  newMessage: {
    label: "someone sends me a message",
    defaultEnabled: true,
  },
  classifiedAdExpiring: {
    label: "one of my classified ads is about to expire",
    defaultEnabled: true,
  },
  // Admin-only in practice — only ever sent to superadmins, since they're
  // the audience for the /admin/events/comments moderation queue (#144). Hidden
  // from the preferences form for anyone else (my-account/profile.tsx).
  commentReported: {
    label: "a comment is reported",
    defaultEnabled: true,
  },
  // Admin-only like commentReported above — the audience for the
  // /admin/users/message-reports queue (#200).
  messageReported: {
    label: "a message or conversation is reported",
    defaultEnabled: true,
  },
  // Admin-only like the two above — the audience for reported classified
  // ads (#207; the queue itself is #208).
  classifiedAdReported: {
    label: "a classified ad is reported",
    defaultEnabled: true,
  },
} as const;

export type NotificationType = keyof typeof NOTIFICATION_TYPES;

export const ALL_NOTIFICATION_TYPES = Object.keys(
  NOTIFICATION_TYPES,
) as NotificationType[];
