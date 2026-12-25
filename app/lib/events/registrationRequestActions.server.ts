import type { AuthUser } from "~/lib/auth-context";
import { assertCanReviewRequest } from "~/lib/events/eventAbility.server";
import {
  acceptPerformerRequestAndNotify,
  rejectPerformerRequestAndNotify,
} from "~/lib/events/applicationNotifications.server";
import { reassignRegistrationRequest } from "~/lib/events/requestReassignment.server";

/**
 * Shared "approveRequest"/"rejectRequest"/"reassignRequest" action-case
 * bodies for events/manage/attendees.tsx and admin/series/show.tsx — a
 * request against any approval-required tier of either an event's or a
 * series' category can land on either page (#171), so both routes need the
 * same per-request review check rather than trusting the page-level
 * manage-event/manage-series gate (#181/#269: managing the event/series
 * doesn't imply review rights on every request against it).
 */

export async function approveRequestAction(
  requestId: number,
  currentUser: AuthUser | null | undefined,
) {
  await assertCanReviewRequest(currentUser, requestId);
  return acceptPerformerRequestAndNotify(requestId);
}

export async function rejectRequestAction(
  requestId: number,
  currentUser: AuthUser | null | undefined,
) {
  await assertCanReviewRequest(currentUser, requestId);
  return rejectPerformerRequestAndNotify(requestId);
}

export async function reassignRequestAction(
  requestId: number,
  targetEventId: number,
  currentUser: AuthUser | null | undefined,
) {
  await assertCanReviewRequest(currentUser, requestId);
  return reassignRegistrationRequest(requestId, targetEventId);
}
