/**
 * Shared status copy/color for a member's own registration or pending
 * request, used anywhere that status is shown outside the RSVP widget
 * itself (RsvpButton has its own near-identical copy for the two active
 * states, since it also needs the cancel-button labels/dialog text that go
 * with them).
 */
export const RSVP_STATUS_BADGE = {
  confirmed: {
    text: "✓ You're going!",
    className: "text-green-700 font-medium",
  },
  waitlisted: {
    text: "You're on the waitlist",
    className: "text-yellow-700 font-medium",
  },
  cancelled: { text: "Cancelled", className: "text-gray-500" },
  pending: { text: "Pending review", className: "text-blue-700 font-medium" },
  awaiting_payment: {
    text: "Payment pending",
    className: "text-amber-600 font-medium",
  },
} as const;

export type StatusBadge = { text: string; className: string };

/** What to say about a member's part in an event: a cancelled event trumps their own status. */
export function myEventStatusBadge(
  eventCancelled: boolean,
  status: keyof typeof RSVP_STATUS_BADGE,
): StatusBadge {
  return eventCancelled
    ? { text: "Event cancelled", className: "text-gray-500 font-medium" }
    : RSVP_STATUS_BADGE[status];
}
