import {
  formatEventDate as formatDate,
  formatEventTime,
} from "~/lib/dateFormat";
import { mailTransport } from "~/lib/mail.server";
import type { events, eventSeries } from "~/lib/db/schema";
import type { InferSelectModel } from "drizzle-orm";
import { effectiveEventInfoFromEvent } from "~/lib/events/effectiveEventInfo";
import { onlineDetailsFromEffective } from "~/lib/events/onlineDetails";
import {
  getNotifiableEventHosts,
  type EventHost,
} from "~/lib/events/hosts.server";
import { getNotifiableEventReviewers } from "~/lib/events/eventAbility.server";
import type { NotificationType } from "~/lib/notifications";
import { formatCents } from "~/lib/money";
import { sendTemplatedMail } from "~/emails/send";
import { RsvpConfirmation } from "~/emails/templates/RsvpConfirmation.server";
import { WaitlistNotice } from "~/emails/templates/WaitlistNotice.server";
import { WaitlistPromotion } from "~/emails/templates/WaitlistPromotion.server";
import { WaitlistPromotionPaymentNeeded } from "~/emails/templates/WaitlistPromotionPaymentNeeded.server";
import { RsvpCancellation } from "~/emails/templates/RsvpCancellation.server";
import { HostNotification } from "~/emails/templates/HostNotification.server";
import { MemberNotification } from "~/emails/templates/MemberNotification.server";
import { eventLocalSchedule } from "~/lib/events/eventTime";

type Event = InferSelectModel<typeof events>;
type Series = InferSelectModel<typeof eventSeries>;
type User = { name: string; email: string };

function eventTitle(event: Event, series: Series | null): string {
  return effectiveEventInfoFromEvent(event, series).title ?? "Event";
}

// Only for emails that go to someone with a confirmed spot (#387).
function onlineDetails(event: Event, series: Series | null) {
  return onlineDetailsFromEffective(effectiveEventInfoFromEvent(event, series));
}

// Not env-driven (unlike a real siteUrl() would need to be to also work on
// staging) — just a local dedup of the literal this file otherwise repeats
// on every manage/comment/admin link it builds.
const SITE_ORIGIN = "https://www.songwritersinseattle.com";
function siteUrl(path: string): string {
  return `${SITE_ORIGIN}${path}`;
}

export function formatEventDate(
  date: string,
  startTime?: string | null,
): string {
  const dateStr = formatDate(date);
  return startTime ? `${dateStr} at ${formatEventTime(startTime)}` : dateStr;
}

/** "Monday, June 1 at 7:00 PM" for an event, read in the event's own zone. */
export function eventDateTime(event: Parameters<typeof eventLocalSchedule>[0]) {
  const { date, startTime } = eventLocalSchedule(event);
  return formatEventDate(date, startTime);
}

/**
 * Shared shape for every host-facing activity notification
 * (sendHostRsvpNotification, sendHostCancellationNotification,
 * sendHostWaitlistPromotionNotification,
 * sendHostApplicationSubmittedNotification,
 * sendHostApplicationWithdrawnNotification,
 * sendHostApplicationDecidedNotification, sendHostCommentNotification) — HostNotification's own doc
 * comment has the "Hi {host}, {what happened}, ..." shape these all share.
 */
async function sendHostEmail({
  host,
  subject,
  bodyLine,
  dateStr,
  quote,
  manageUrl,
  ctaLabel,
  replyTo,
}: {
  host: User;
  subject: string;
  bodyLine: string;
  dateStr?: string;
  quote?: string;
  manageUrl: string;
  ctaLabel: string;
  replyTo?: string;
}): Promise<void> {
  await sendTemplatedMail({
    transport: mailTransport,
    to: host.email,
    replyTo,
    subject,
    element: (
      <HostNotification
        hostName={host.name}
        previewText={subject}
        bodyLine={bodyLine}
        dateStr={dateStr}
        quote={quote}
        manageUrl={manageUrl}
        ctaLabel={ctaLabel}
      />
    ),
  });
}

/**
 * Same shape as sendHostEmail above, for the two comment-activity
 * notifications addressed to a member rather than a host
 * (sendEventCommentNotification/sendCommentReplyNotification below).
 */
async function sendMemberEmail({
  member,
  subject,
  bodyLine,
  quote,
  ctaUrl,
  ctaLabel,
}: {
  member: User;
  subject: string;
  bodyLine: string;
  quote?: string;
  ctaUrl: string;
  ctaLabel: string;
}): Promise<void> {
  await sendTemplatedMail({
    transport: mailTransport,
    to: member.email,
    subject,
    element: (
      <MemberNotification
        memberName={member.name}
        previewText={subject}
        bodyLine={bodyLine}
        quote={quote}
        ctaUrl={ctaUrl}
        ctaLabel={ctaLabel}
      />
    ),
  });
}

export async function sendRsvpConfirmation(
  user: User,
  event: Event,
  series: Series | null,
): Promise<void> {
  const title = eventTitle(event, series);
  const dateStr = eventDateTime(event);

  await sendTemplatedMail({
    transport: mailTransport,
    to: user.email,
    subject: `RSVP confirmed: ${title}`,
    element: (
      <RsvpConfirmation
        userName={user.name}
        eventTitle={title}
        dateStr={dateStr}
        onlineDetails={onlineDetails(event, series)}
      />
    ),
  });
}

export async function sendWaitlistNotice(
  user: User,
  event: Event,
  series: Series | null,
): Promise<void> {
  const title = eventTitle(event, series);
  const dateStr = eventDateTime(event);

  await sendTemplatedMail({
    transport: mailTransport,
    to: user.email,
    subject: `You're on the waitlist: ${title}`,
    element: (
      <WaitlistNotice
        userName={user.name}
        eventTitle={title}
        dateStr={dateStr}
      />
    ),
  });
}

export async function sendRsvpCancellation(
  user: User,
  event: Event,
  series: Series | null,
  previousStatus: "confirmed" | "waitlisted",
): Promise<void> {
  const title = eventTitle(event, series);
  const bodyLine =
    previousStatus === "waitlisted"
      ? `You've left the waitlist for "${title}" on ${eventLocalSchedule(event).date}.`
      : `Your RSVP for "${title}" on ${eventLocalSchedule(event).date} has been cancelled.`;

  const subject =
    previousStatus === "waitlisted"
      ? `Removed from waitlist: ${title}`
      : `RSVP cancelled: ${title}`;

  await sendTemplatedMail({
    transport: mailTransport,
    to: user.email,
    subject,
    element: (
      <RsvpCancellation
        userName={user.name}
        previewText={subject}
        bodyLine={bodyLine}
      />
    ),
  });
}

export async function sendWaitlistPromotion(
  user: User,
  event: Event,
  series: Series | null,
  chargedAmount: number | null = null,
): Promise<void> {
  const title = eventTitle(event, series);
  const chargeLine = chargedAmount
    ? `We charged your card on file ${formatCents(chargedAmount)} to hold your spot.`
    : null;
  await sendTemplatedMail({
    transport: mailTransport,
    to: user.email,
    subject: `You're off the waitlist: ${title}`,
    element: (
      <WaitlistPromotion
        attendeeName={user.name}
        eventTitle={title}
        dateStr={eventDateTime(event)}
        chargeLine={chargeLine}
        onlineDetails={onlineDetails(event, series)}
      />
    ),
  });
}

/**
 * Sent when a waitlisted attendee is promoted but their saved card
 * (#158) was declined or needs additional authentication for the
 * off-session charge (#159) — unlike {@link sendWaitlistPromotion}, they
 * aren't confirmed yet and need to act before `hoursUntilExpiry` runs out,
 * or the spot cascades to the next person on the list
 * (docs/capacity-holds-design.md).
 */
export async function sendWaitlistPromotionPaymentNeeded(
  user: User,
  event: Event,
  series: Series | null,
  hoursUntilExpiry: number,
): Promise<void> {
  const title = eventTitle(event, series);
  await sendTemplatedMail({
    transport: mailTransport,
    to: user.email,
    subject: `Action needed to keep your spot: ${title}`,
    element: (
      <WaitlistPromotionPaymentNeeded
        attendeeName={user.name}
        eventTitle={title}
        dateStr={eventDateTime(event)}
        hoursUntilExpiry={hoursUntilExpiry}
        eventUrl={siteUrl(`/events/${event.id}`)}
      />
    ),
  });
}

export async function sendHostRsvpNotification(
  host: User,
  attendee: User,
  event: Event,
  series: Series | null,
  status: "confirmed" | "waitlisted",
): Promise<void> {
  const title = eventTitle(event, series);
  const statusLine =
    status === "waitlisted"
      ? `${attendee.name} (${attendee.email}) joined the waitlist for: ${title}`
      : `${attendee.name} (${attendee.email}) just RSVP'd for: ${title}`;

  await sendHostEmail({
    host,
    subject: `${status === "waitlisted" ? "New waitlist signup" : "New RSVP"}: ${title}`,
    bodyLine: statusLine,
    dateStr: eventDateTime(event),
    manageUrl: siteUrl(`/events/${event.id}/manage`),
    ctaLabel: "Manage this event",
  });
}

export async function sendHostCancellationNotification(
  host: User,
  attendee: User,
  event: Event,
  series: Series | null,
  previousStatus: "confirmed" | "waitlisted",
): Promise<void> {
  const title = eventTitle(event, series);
  const bodyLine =
    previousStatus === "waitlisted"
      ? `${attendee.name} (${attendee.email}) left the waitlist for "${title}" on ${eventLocalSchedule(event).date}.`
      : `${attendee.name} (${attendee.email}) cancelled their RSVP for "${title}" on ${eventLocalSchedule(event).date}.`;

  await sendHostEmail({
    host,
    subject:
      previousStatus === "waitlisted"
        ? `Waitlist signup removed: ${title}`
        : `RSVP cancelled: ${title}`,
    bodyLine,
    manageUrl: siteUrl(`/events/${event.id}/manage`),
    ctaLabel: "Manage this event",
  });
}

export async function sendHostWaitlistPromotionNotification(
  host: User,
  attendee: User,
  event: Event,
  series: Series | null,
): Promise<void> {
  const title = eventTitle(event, series);

  await sendHostEmail({
    host,
    subject: `Waitlist spot filled: ${title}`,
    bodyLine: `${attendee.name} (${attendee.email}) was promoted from the waitlist and is now confirmed for: ${title}`,
    dateStr: eventDateTime(event),
    manageUrl: siteUrl(`/events/${event.id}/manage`),
    ctaLabel: "Manage this event",
  });
}

type Applicant = { name: string; email: string };

export async function sendHostApplicationSubmittedNotification(
  host: User,
  applicant: Applicant,
  tierName: string,
  event: Event,
  series: Series | null,
): Promise<void> {
  const title = eventTitle(event, series);

  await sendHostEmail({
    host,
    subject: `New application: ${title}`,
    bodyLine: `${applicant.name} (${applicant.email}) applied for "${tierName}" at: ${title}`,
    dateStr: eventDateTime(event),
    // Lets a host hit "Reply" and land straight in a message to the
    // applicant, instead of nowhere (or copy-pasting their address out of
    // the body line above) — #268.
    replyTo: applicant.email,
    manageUrl: siteUrl(`/events/${event.id}/manage`),
    ctaLabel: "Review applications",
  });
}

export async function sendApplicationWithdrawalConfirmation(
  user: User,
  tierName: string,
  event: Event,
  series: Series | null,
): Promise<void> {
  const title = eventTitle(event, series);
  const subject = `Application withdrawn: ${title}`;

  await sendTemplatedMail({
    transport: mailTransport,
    to: user.email,
    subject,
    element: (
      <RsvpCancellation
        userName={user.name}
        previewText={subject}
        bodyLine={`Your accepted "${tierName}" application for "${title}" on ${eventLocalSchedule(event).date} has been withdrawn.`}
        secondaryLine="If you change your mind, you can apply again at:"
        ctaLabel="View event"
        ctaHref={siteUrl(`/events/${event.id}`)}
      />
    ),
  });
}

export async function sendHostApplicationWithdrawnNotification(
  host: User,
  applicant: Applicant,
  tierName: string,
  event: Event,
  series: Series | null,
): Promise<void> {
  const title = eventTitle(event, series);

  await sendHostEmail({
    host,
    subject: `Application withdrawn: ${title}`,
    bodyLine: `${applicant.name} (${applicant.email}) withdrew their accepted "${tierName}" application for: ${title}`,
    dateStr: eventDateTime(event),
    manageUrl: siteUrl(`/events/${event.id}/manage`),
    ctaLabel: "Manage this event",
  });
}

export async function sendHostApplicationDecidedNotification(
  host: User,
  applicant: Applicant,
  tierName: string,
  event: Event,
  series: Series | null,
  decision: "accepted" | "rejected",
): Promise<void> {
  const title = eventTitle(event, series);
  const verb = decision === "accepted" ? "approved" : "rejected";

  await sendHostEmail({
    host,
    subject: `Application ${verb}: ${title}`,
    bodyLine: `${applicant.name} (${applicant.email})'s application for "${tierName}" at "${title}" was ${verb}.`,
    dateStr: eventDateTime(event),
    manageUrl: siteUrl(`/events/${event.id}/manage`),
    ctaLabel: "Manage this event",
  });
}

export async function sendHostCommentNotification(
  host: User,
  commenter: User,
  event: Event,
  series: Series | null,
  commentBody: string,
): Promise<void> {
  const title = eventTitle(event, series);

  await sendHostEmail({
    host,
    subject: `New comment: ${title}`,
    bodyLine: `${commenter.name} (${commenter.email}) commented on "${title}":`,
    quote: commentBody,
    manageUrl: siteUrl(`/events/${event.id}`),
    ctaLabel: "View comment",
  });
}

export async function sendEventCommentNotification(
  attendee: User,
  commenter: User,
  event: Event,
  series: Series | null,
  commentBody: string,
): Promise<void> {
  const title = eventTitle(event, series);

  await sendMemberEmail({
    member: attendee,
    subject: `New comment: ${title}`,
    bodyLine: `${commenter.name} commented on "${title}", which you're attending:`,
    quote: commentBody,
    ctaUrl: siteUrl(`/events/${event.id}`),
    ctaLabel: "View comment",
  });
}

export async function sendCommentReplyNotification(
  participant: User,
  replier: User,
  event: Event,
  series: Series | null,
  commentBody: string,
): Promise<void> {
  const title = eventTitle(event, series);

  await sendMemberEmail({
    member: participant,
    subject: `New reply: ${title}`,
    bodyLine: `${replier.name} replied to a comment thread you're part of on "${title}":`,
    quote: commentBody,
    ctaUrl: siteUrl(`/events/${event.id}`),
    ctaLabel: "View reply",
  });
}

/**
 * Tells an admin that something was reported (#207), for every kind of
 * report that goes through ~/lib/reports.server. The email names what was
 * reported and links to it
 * (`summary.url` is a site path). A summary for something private (a
 * message) doesn't quote it: it only says that it was reported and links to
 * the moderation queue. Something already public (a comment) can be quoted
 * via `summary.quote`.
 */
export async function sendReportedNotification(
  admin: User,
  reporter: User,
  summary: {
    subject: string;
    description: string;
    url: string;
    ctaLabel: string;
    quote?: string;
  },
  reason: string | null,
): Promise<void> {
  await sendHostEmail({
    host: admin,
    subject: summary.subject,
    bodyLine:
      `${reporter.name} (${reporter.email}) reported ${summary.description}` +
      (reason ? ` — reason: ${reason}` : "") +
      ".",
    quote: summary.quote,
    manageUrl: siteUrl(summary.url),
    ctaLabel: summary.ctaLabel,
  });
}

/**
 * Fans a host-activity notification of the given type out to every event
 * host who hasn't opted out of it. Awaits every send — each is still
 * independently caught so one slow or failing host doesn't block or fail
 * the others, but the caller waits for all of them rather than racing the
 * response against a Lambda execution context that could freeze before
 * an unawaited send completes (see the attendee-facing sends in
 * rsvpNotifications.server.ts and detail.tsx, which have the same
 * constraint).
 */
export async function notifyEventHosts(
  eventId: number,
  type: NotificationType,
  notify: (host: EventHost) => Promise<void>,
): Promise<void> {
  const hosts = await getNotifiableEventHosts(eventId, type);
  await Promise.all(hosts.map((host) => notify(host).catch(console.error)));
}

/**
 * Same shape as notifyEventHosts, but for the two application-review
 * notification types (hostApplicationSubmitted/hostApplicationDecided)
 * whose audience is "whoever can currently review this event's
 * applications" rather than "whoever hosts it" (#186) — those stopped
 * being the same audience once #181 let a category require a permission
 * narrower/wider than plain hosting.
 */
export async function notifyEventReviewers(
  eventId: number,
  type: NotificationType,
  notify: (reviewer: EventHost) => Promise<void>,
): Promise<void> {
  const reviewers = await getNotifiableEventReviewers(eventId, type);
  await Promise.all(
    reviewers.map((reviewer) => notify(reviewer).catch(console.error)),
  );
}
