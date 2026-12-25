import { errors } from "~/lib/errors";
import { defineSweep } from "./defineSweep";
import { pruneAndReportWork } from "~/lib/workClaims.server";

// The daily tidy of `work_claims` (#511). A completed claim is kept for 90 days,
// which has to outlast any unit coming due again: the classified ad reminder is
// keyed by the ad's expiry (over within days of its claim), and an event's
// announcement is a one-off. A new scope with a longer memory than that needs a
// longer `retentionMs`, or a key that doesn't recur.
export const handler = defineSweep("prune-work-claims", (now) =>
  pruneAndReportWork(now, { errors }),
);
