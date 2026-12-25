// The scheduled sweeps (agent-docs/sweeps.md): each sweep's name, which is
// also its handler file (`app/handlers/<name>.ts`, exporting `handler`), and
// how often it runs. ballast.config.ts gives this to the sweeps() plugin to
// create a cron per sweep, and
// defineSweep takes its name from here, so a sweep exists in one place and
// the schedule sits beside the code it runs.
//
// This file must import nothing but types. ballast.config.ts is loaded at deploy time,
// with no app environment and no `~` alias, so it can't pull in anything that
// touches the database, the env or Stripe (which is why the schedule can't
// just live in each handler file).

import type { SweepSchedules } from "@ballast-js/jobs/sweeps";

export const SWEEPS = {
  // Releases abandoned checkout holds (#125, docs/capacity-holds-design.md),
  // then fills the waitlist. Sends real email through SES in every deployed
  // stage (see ~/lib/mail.server and the staging-only EMAIL_OVERRIDE_RECIPIENT
  // in sst.config.ts).
  "expire-checkout-holds": { every: "5 minutes" },
  // Expires classified ads past their 30-day term (#206) and queues the
  // reminder email for ads about to (#490). Hourly is plenty: an ad lapsing or
  // being reminded up to an hour late changes nothing a member would notice.
  "expire-classified-ads": { every: "1 hour" },
  // Purges uploads that were never attached to anything (#499): the blob row
  // and its file. Daily is plenty; the grace period is a day, so this is only
  // ever tidying.
  "purge-unattached-blobs": { every: "1 day" },
  // Deletes completed work_claims past their retention and reports claims that
  // keep being retried without finishing (#511). Daily is plenty: it is only
  // ever tidying and watching.
  "prune-work-claims": { every: "1 day" },
} as const satisfies SweepSchedules;

export type SweepName = keyof typeof SWEEPS;
