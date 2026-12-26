import { testQueue } from "@ballast-js/jobs/testing";

/**
 * Records what the app queued, as `queue.queued`, rather than dropping it.
 * `queue.failNext()` makes queuing fail. Reset before each test.
 */
export const queue = testQueue();
