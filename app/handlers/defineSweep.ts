import { createDefineSweep } from "@ballast-js/jobs/sweeps";
import type { SweepName } from "./sweeps";

const defineLoggedSweep = createDefineSweep<SweepName>();

/**
 * A scheduled sweep: work that runs on a timer rather than in answer to a
 * request, finding whatever has come due (stale checkout holds, ads past
 * their term) and acting on it. Export the result of this as `handler` from a
 * file of the same name in this directory, and add the sweep and its schedule
 * to SWEEPS in sweeps.ts, which `name` is checked against. ballast.config.ts gives
 * that registry to the sweeps() plugin, which creates the cron, and every sweep gets the shared
 * environment and permissions, so a new one needs no cron boilerplate of its
 * own. See agent-docs/sweeps.md.
 *
 * `run` gets the time to use as "now" (so a test can pass any), and returns a
 * small summary of what it did, which is written as one JSON line, so
 * CloudWatch shows what each run did and not only that it ran. The handler
 * sstAppInfra generates around the file reports a throw to Sentry before the
 * Lambda freezes.
 */
export function defineSweep<TResult extends Record<string, unknown>>(
  name: SweepName,
  run: (now: Date) => Promise<TResult>,
) {
  return defineLoggedSweep(name, run);
}
