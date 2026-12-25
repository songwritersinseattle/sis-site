import { defineSweep } from "./defineSweep";
import {
  classifiedAdReminderKey,
  expireClassifiedAds,
  findClassifiedAdsDueForReminder,
} from "~/lib/classifieds.server";
import { processClaimed } from "~/lib/workClaims.server";
import { sendClassifiedAdExpiringNotificationJob } from "~/jobs/sendClassifiedAdExpiringNotification";

// The hourly classified ads sweep (#206, #490). Runs with the same full
// environment as the rest of the app (see appEnvironment in sst.config.ts),
// so it uses the app's own db and job queue.

/**
 * How long a reminder's claim holds before a later run may take it over, if
 * the run that made it died before queueing the email. Shorter than the sweep's
 * hour, so the next run retries; the email job re-reads the ad, and the worst
 * a crash between queueing and completing can do is send the reminder twice.
 */
const REMINDER_LEASE_MS = 30 * 60 * 1000;

/**
 * Queues an expiry reminder for each ad that has come within the reminder
 * window, once per term (see classifiedAdReminderKey). An ad whose reminder
 * couldn't be queued is released, so the next sweep tries it again, and the
 * failure is reported after the rest were tried.
 */
export async function remindExpiringClassifiedAds(
  now: Date,
  enqueue: (payload: { adId: number }) => Promise<void> = (payload) =>
    sendClassifiedAdExpiringNotificationJob.perform(payload),
): Promise<number> {
  return processClaimed({
    scope: "expire-classified-ads",
    items: await findClassifiedAdsDueForReminder(now),
    keyOf: classifiedAdReminderKey,
    act: ({ id }) => enqueue({ adId: id }),
    now,
    leaseMs: REMINDER_LEASE_MS,
    failureMessage: (count) =>
      `Couldn't queue ${count} classified ad reminder(s)`,
  });
}

export const handler = defineSweep("expire-classified-ads", async (now) => ({
  expiredCount: await expireClassifiedAds(now),
  remindedCount: await remindExpiringClassifiedAds(now),
}));
