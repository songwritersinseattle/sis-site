import type { SentryLambdaOptions } from "@ballast-js/errors/sentry/lambda";
import * as Sentry from "@sentry/aws-serverless";
import { errors } from "~/lib/errors";
import { NO_PII_DATA_COLLECTION } from "~/lib/sentryDataCollection";

// Sentry for the Lambdas that don't go through app/entry.server.tsx: the
// migrator, the jobs consumer and the sweeps.
// It reads the environment directly, so it can't fail on an unrelated setting.
const dsn = process.env.SENTRY_DSN;

export default {
  sdk: Sentry,
  init: dsn
    ? {
        dsn,
        tracesSampleRate: 1.0,
        dataCollection: NO_PII_DATA_COLLECTION,
        debug: !!process.env.SENTRY_DEBUG_LOGGING,
      }
    : undefined,
  errors,
} satisfies SentryLambdaOptions;
