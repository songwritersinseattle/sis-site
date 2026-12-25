import { classifiedAdReminderCutoff } from "~/lib/db/schema";
import { formatShortDate } from "~/lib/dateFormat";
import { sendTemplatedMail } from "~/emails/send";
import { MemberNotification } from "~/emails/templates/MemberNotification.server";
import { isNotificationEnabled } from "~/lib/notifications.server";
import { defineJob } from "./defineJob";
import { findAdWithPoster } from "~/lib/repositories/classifiedAds.server";

/**
 * Emails the poster of a classified ad that it's about to expire (#490),
 * with a link to renew it. Queued by the hourly sweep
 * (app/handlers/expire-classified-ads.ts), which claims each ad once per
 * term.
 *
 * It reads the ad back rather than trusting the payload: between being
 * queued and running, the ad may have been renewed (a fresh term, so no
 * longer about to expire), fulfilled, expired, deleted, or its poster
 * suspended or opted out, and none of those should still get an email. A
 * failed send throws, so the queue retries it.
 */
export const sendClassifiedAdExpiringNotificationJob = defineJob<{
  adId: number;
}>({
  name: "sendClassifiedAdExpiringNotification",
  async handler({ adId }, { db, mailTransport }) {
    const ad = await findAdWithPoster(db, adId);
    if (!ad) return;

    const now = new Date();
    const stillDue =
      ad.status === "open" &&
      ad.expiresAt > now &&
      ad.expiresAt <= classifiedAdReminderCutoff(now);
    if (!stillDue) return;

    const { poster } = ad;
    if (poster.banned) return;
    if (!(await isNotificationEnabled(poster.id, "classifiedAdExpiring", db))) {
      return;
    }

    const expiryDate = formatShortDate(ad.expiresAt);
    await sendTemplatedMail({
      transport: mailTransport,
      to: poster.email,
      subject: `Your classified ad expires on ${expiryDate}`,
      element: (
        <MemberNotification
          memberName={poster.name}
          previewText={`Your classified ad "${ad.title}" expires on ${expiryDate}`}
          bodyLine={`Your classified ad "${ad.title}" expires on ${expiryDate}. Renew it to keep it up for another month.`}
          ctaUrl={`https://www.songwritersinseattle.com/classifieds/${ad.id}/edit`}
          ctaLabel="Renew your ad"
        />
      ),
    });
  },
});
