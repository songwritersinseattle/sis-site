import type { payments, registrationRequests } from "~/lib/db/schema";
import {
  answersForDisplay,
  parseRegistrationAdditionalInfo,
  resolveApplicantIdentity,
  type AnswerDisplay,
  type TierFieldLike,
} from "~/lib/events/registrationInfo";

export type PaymentStatus = (typeof payments.$inferSelect)["status"];
export type PaymentMethod = (typeof payments.$inferSelect)["method"];

/**
 * Label for a registration's payment in an organizer's attendee list. Money
 * recorded by hand (cash, check) is called out by method so it can be
 * reconciled at the door; anything that went through Stripe keeps the plain
 * status label.
 */
export function registrantPaymentLabel(
  status: PaymentStatus | null,
  method: PaymentMethod | null,
): string {
  if (method && method !== "stripe" && status === "succeeded") {
    return `Paid (${method})`;
  }
  return paymentStatusLabel(status);
}

/**
 * Human-readable label for a registration's payment status, or `null` when
 * it never had a payment row (a free tier, or a tier that isn't priced) —
 * distinct from `"pending"`, which means a charge is in flight.
 */
export function paymentStatusLabel(status: PaymentStatus | null): string {
  switch (status) {
    case null:
      return "Free";
    case "pending":
      return "Payment pending";
    case "succeeded":
      return "Paid";
    case "failed":
      return "Payment failed";
    case "refunded":
      return "Refunded";
    case "partially_refunded":
      return "Partially refunded";
  }
}

export type RegistrationRequestDisplay = {
  id: number;
  eventId: number;
  tierId: number;
  /** The site account this application is linked to, if any — an
   * application isn't necessarily tied to one (see {@link userId} on
   * registrationRequests). Used to confidently match the applicant's other
   * requests/registrations across events (#266). */
  userId: string | null;
  status: "pending" | "accepted" | "rejected" | "withdrawn";
  // Resolved from the applied tier's database-driven fields (whichever the
  // admin marked with the "name"/"email"/"url" role), not fixed field
  // names — the apply form's questions are entirely admin-configurable
  // per tier.
  name: string;
  email: string;
  url: string | null;
  /** Every other field the tier asks, in its configured order. */
  answers: AnswerDisplay[];
  /**
   * The complete, unfiltered answers map (including name/email/url-role
   * slugs), for re-seeding the apply form's fields when editing a pending
   * application — {@link answers} above deliberately omits those slugs
   * since they're already surfaced via name/email/url.
   */
  rawAnswers: Record<string, string | null>;
  preferredDate: string;
  /** e.g. "First Fridays — 2026-06-06" — shown only in cross-series views */
  eventLabel?: string;
  /** The tier's name — shown only when a view spans more than one approval-required tier (#171). */
  tierName?: string;
  createdAt: Date;
  /**
   * The applicant's other confirmed past performances, most recent first —
   * only populated for a "pending" request (the one status a host is
   * actively deciding on) by attachPastPerformances
   * (applicantHistory.server.ts), `undefined` everywhere else including any
   * not-yet-attached "pending" request.
   */
  pastPerformances?: PastPerformance[];
  /**
   * The applicant's site profile (#270), attached by attachApplicantProfiles
   * (applicantProfile.server.ts) — `undefined` until that runs, `null` once
   * resolved if {@link userId} is unset (no linked account at all, distinct
   * from an account that just hasn't set a photo/bio).
   */
  applicantProfile?: ApplicantProfile | null;
};

export type ApplicantProfile = {
  image: string | null;
  bio: string | null;
};

export type PastPerformance = {
  registrationId: number;
  eventId: number;
  eventLabel: string;
  tierName: string;
};

export type RosterEntryDisplay = {
  id: number;
  requestId: number | null;
  name: string;
  email: string;
  url: string | null;
  answers: AnswerDisplay[];
  notes: string | null;
  paymentStatus: PaymentStatus | null;
  /** The tier's name — shown only when a view spans more than one approval-required tier (#171). */
  tierName?: string;
};

export function toRequestDisplay(
  req: typeof registrationRequests.$inferSelect,
  fields: TierFieldLike[],
  eventLabel?: string,
  tierName?: string,
): RegistrationRequestDisplay {
  const info = parseRegistrationAdditionalInfo(req.additionalInfo);
  const { name, email, url } = resolveApplicantIdentity(fields, info.answers);
  return {
    id: req.id,
    eventId: req.eventId,
    tierId: req.tierId,
    userId: req.userId,
    status: req.status as RegistrationRequestDisplay["status"],
    name,
    email,
    url,
    answers: answersForDisplay(fields, info.answers),
    rawAnswers: info.answers,
    preferredDate: info.preferredDate ?? "—",
    eventLabel,
    tierName,
    createdAt: req.createdAt,
  };
}
