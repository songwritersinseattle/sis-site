import {
  asyncProducer,
  createJobQueue,
  type Job as QueuedJob,
} from "@ballast-js/jobs";
import type { Transporter } from "nodemailer";
import { db, type Db } from "~/lib/db";
import { mailTransport } from "~/lib/mail.server";
import { env } from "~/lib/env";
import { errors } from "~/lib/errors";

/**
 * This app's background job queue: its answer to "what would ActiveJob look
 * like in this stack". The mechanics are @ballast-js/jobs; this file is what's
 * particular to the app.
 *
 * `env.JOB_ADAPTER` (required, one explicit setting per environment, like
 * Rails' `config.active_job.queue_adapter`) decides what `.perform()` does:
 *   "async" - runs the handler in-process without making the caller wait
 *   "test"  - nothing (a test that wants the behavior calls `.handler()`,
 *             or selects another adapter with `withJobAdapter`)
 *   "sqs"   - sends a message to the queue that every job shares, for the
 *             consumer Lambda to run (see the sqsJobs() plugin)
 *
 * A job's `delaySeconds` only applies under "sqs". See
 * app/jobs/sendNewMessageNotification.ts for why that's the right behavior.
 */

/** What a job's handler depends on. */
export type JobContext = {
  db: Db;
  mailTransport: Pick<Transporter, "sendMail">;
  listmonk: {
    url: string;
    apiUser: string;
    apiKey: string;
    listId: string;
  } | null;
};

// `db`/`mailTransport` are this app's own long-lived singletons, so there's
// nothing to construct per invocation, and no pool to close after a batch
// (closing it would break warm starts of the same Lambda).
function buildJobContext(): JobContext {
  const listmonk =
    env.LISTMONK_URL &&
    env.LISTMONK_API_USER &&
    env.LISTMONK_API_KEY &&
    env.LISTMONK_LIST_ID
      ? {
          url: env.LISTMONK_URL,
          apiUser: env.LISTMONK_API_USER,
          apiKey: env.LISTMONK_API_KEY,
          listId: env.LISTMONK_LIST_ID,
        }
      : null;
  return { db, mailTransport, listmonk };
}

export const jobs = createJobQueue<JobContext>({
  // Only "async" needs a producer from here. Ballast's default covers the other
  // two: the queue the sqsJobs() plugin provides when deployed, and nothing under
  // test (where `withJobProducer` can also watch what is queued).
  producer: () => (env.JOB_ADAPTER === "async" ? asyncProducer() : undefined),
  context: buildJobContext,
  onError: (error, info) => {
    console.error(`Job "${info.jobName}" failed (${info.source}):`, error);
    errors.report(error);
  },
});

export const { defineJob } = jobs;

export type Job<TPayload> = QueuedJob<TPayload, JobContext>;
