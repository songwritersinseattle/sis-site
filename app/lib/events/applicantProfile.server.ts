import { db, type DbOrTx } from "~/lib/db";
import { getUserProfilesByIds } from "~/lib/users.server";
import type { RegistrationRequestDisplay } from "~/lib/events/display";

/**
 * Attaches each request's linked applicant's site profile (#270) for
 * `ApplicationDetailDialog` — unlike attachPastPerformances
 * (applicantHistory.server.ts) this runs for every status, not just
 * "pending", since the dialog can reopen on an already-decided request too.
 */
export async function attachApplicantProfiles(
  requests: RegistrationRequestDisplay[],
  dbOrTx: DbOrTx = db,
): Promise<RegistrationRequestDisplay[]> {
  const userIds = [
    ...new Set(requests.flatMap((req) => (req.userId ? [req.userId] : []))),
  ];
  const profiles = await getUserProfilesByIds(userIds, dbOrTx);
  return requests.map((req) => ({
    ...req,
    applicantProfile: req.userId ? (profiles.get(req.userId) ?? null) : null,
  }));
}
