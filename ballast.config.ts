/**
 * The Ballast plugins this app uses (see @ballast-js/app). `ballast()` in vite.config.ts and `sstAppInfra` in
 * sst.config.ts both read this, so like envManifest.ts it must import nothing that needs the app's environment or the
 * `~` alias.
 */
import { defineBallast } from "@ballast-js/app/config";
import { images } from "@ballast-js/attachments/plugin";
import { pgDatabase } from "@ballast-js/database/plugin";
import { sentry } from "@ballast-js/errors/sentry/plugin";
import { sqsJobs, sweeps } from "@ballast-js/jobs/plugin";
import { sesMail } from "@ballast-js/mail/plugin";
import { SWEEPS } from "./app/handlers/sweeps";
import { manifest } from "./app/lib/envManifest";

export default defineBallast({
  manifest,
  plugins: [
    // The migrator: runs on every deploy, before the new code goes live
    pgDatabase({
      migrator: {
        poolConfig: "./app/lib/db/pgSsl",
        backfills: "./app/lib/backfills",
      },
    }),
    sqsJobs({
      queue: "./app/jobs",
      timeoutMinutes: 1,
    }),
    sweeps({ schedules: SWEEPS, handlerDir: "app/handlers" }),
    sesMail(),
    images({ attachments: "./app/lib/attachments.server" }),
    sentry({
      client: "./app/sentry.client",
      server: "./app/sentry.server",
      lambda: "./app/sentry.lambda",
      browserDsn: "SENTRY_DSN",
    }),
  ],
});
