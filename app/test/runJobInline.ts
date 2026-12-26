import { runJobInline as runInline } from "@ballast-js/jobs/testing";
import type { Job } from "~/jobs/defineJob";
import { db } from "~/test/db";
import { mailTransport } from "~/test/mail";

/** @ballast-js/jobs/testing's runJobInline, with this app's job context. */
export function runJobInline<T>(job: Job<T>) {
  return runInline(job, () => ({
    db,
    mailTransport,
    listmonk: null,
  }));
}
