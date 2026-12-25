import { runJobInline as runInline } from "@ballast-js/jobs/testing";
import type { Job } from "~/jobs/defineJob";
import { db } from "~/test/db";
import { mockSendMail } from "~/test/mailTransport";

/** @ballast-js/jobs/testing's runJobInline, with this app's job context. */
export function runJobInline<T>(job: Job<T>) {
  return runInline(job, () => ({
    db,
    mailTransport: {
      sendMail: mockSendMail(),
    },
    listmonk: null,
  }));
}
