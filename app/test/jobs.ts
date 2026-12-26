import type { JobProducer } from "@ballast-js/jobs";
import { withJobProducer } from "@ballast-js/jobs/testing";
import { vi } from "vitest";

/**
 * Watches what gets queued. Code run inside `watch` hands its jobs to
 * `perform` instead of dropping them, as tests otherwise do. Clear it between
 * tests with `perform.mockReset()`.
 */
export function recordingProducer() {
  const perform = vi.fn<JobProducer["perform"]>(async () => {});
  return {
    perform,
    watch: <T>(fn: () => T | Promise<T>) => withJobProducer({ perform }, fn),
    /** The name and payload of each job queued, in order. */
    queued: () =>
      perform.mock.calls.map(([{ jobName, payload }]) => ({
        jobName,
        payload,
      })),
  };
}
