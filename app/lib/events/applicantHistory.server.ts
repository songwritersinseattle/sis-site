import { eventLocalSchedule } from "~/lib/events/eventTime";
import { db, type DbOrTx } from "~/lib/db";
import type {
  PastPerformance,
  RegistrationRequestDisplay,
} from "~/lib/events/display";
import { listApprovedPerformancesOfUser } from "~/lib/repositories/registrations.server";

const RECENT_PERFORMANCES_LIMIT = 5;

/**
 * Other confirmed performances by the same applicant, across every
 * approval-required tier and event (#266) — surfaced in the review dialog so
 * a host isn't reviewing an application blind to whether (and how recently)
 * this person has performed with us before.
 *
 * Matched by account only (#279). Every registration belongs to a site
 * account (#349), and legacy guest registrations and applications were
 * linked to placeholder accounts by email, so an applicant's history is
 * whatever is registered under their userId. An applicant with no userId
 * (a legacy guest application nobody linked) has none to show.
 *
 * Stays a query-builder join rather than a relational query: it filters on
 * the tier's `requiresApproval` and orders by the event's date, both columns
 * of joined tables.
 */
export async function getApplicantPastPerformances(
  userId: string | null,
  excludeEventId: number,
  dbOrTx: DbOrTx = db,
): Promise<PastPerformance[]> {
  if (!userId) return [];

  const rows = await listApprovedPerformancesOfUser(
    dbOrTx,
    userId,
    excludeEventId,
    RECENT_PERFORMANCES_LIMIT,
  );

  return rows.map((row) => ({
    registrationId: row.registrationId,
    eventId: row.eventId,
    eventLabel: row.seriesName
      ? `${row.seriesName} — ${eventLocalSchedule(row).date}`
      : eventLocalSchedule(row).date,
    tierName: row.tierName,
  }));
}

/**
 * Attaches {@link getApplicantPastPerformances} to every pending request in
 * a `RequestsTable`/`ApplicationDetailDialog` list — the only status a host
 * is actively deciding on, so the only one worth the extra query per request.
 */
export async function attachPastPerformances(
  requests: RegistrationRequestDisplay[],
  dbOrTx: DbOrTx = db,
): Promise<RegistrationRequestDisplay[]> {
  return Promise.all(
    requests.map(async (req) => {
      if (req.status !== "pending") return req;
      const pastPerformances = await getApplicantPastPerformances(
        req.userId,
        req.eventId,
        dbOrTx,
      );
      return { ...req, pastPerformances };
    }),
  );
}
