import { createPgWorkClaims } from "@ballast-js/jobs/pg/claims";
import { db } from "~/lib/db";
import { workClaims } from "~/lib/db/schema";

/**
 * Progress kept in a `work_claims` row (#508, #517): the tracker for work whose
 * own row has nowhere to say "started", such as a reminder email, which leaves
 * no trace on the ad. The mechanism is @ballast-js/jobs/pg/claims; this binds it
 * to this app's database and table. See the README there for what `leaseMs`
 * means, and agent-docs/sweeps.md.
 */
export const {
  claimWork,
  completeWork,
  releaseWork,
  pruneAndReportWork,
  claimsTracker,
  processClaimed,
} = createPgWorkClaims({ db, table: workClaims });

export type { StuckClaim } from "@ballast-js/jobs/pg/claims";
