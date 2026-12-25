import type { SentryServerEntryOption } from "@ballast-js/errors/sentry/server";
import * as Sentry from "@sentry/react-router";
import { env } from "~/lib/env";
import { NO_PII_DATA_COLLECTION } from "~/lib/sentryDataCollection";

// Sentry starts when appServer runs, which is when entry.server.tsx loads, so it's ready before any request is handled.
// The guard keeps it to deployments, in Lambda or as a production process (a container), and out of `yarn dev` and tests.
const sentryDebug = !!env.SENTRY_DEBUG_LOGGING;
const isLambda = !!env.AWS_LAMBDA_FUNCTION_NAME;
const sentryActive =
  !!env.SENTRY_DSN && (isLambda || env.NODE_ENV === "production");

if (sentryDebug) {
  console.log(
    sentryActive ? "[Sentry] init called" : "[Sentry] skipping init",
    sentryActive
      ? undefined
      : { hasDsn: !!env.SENTRY_DSN, isLambda, nodeEnv: env.NODE_ENV },
  );
}

export default {
  sdk: Sentry,
  init: sentryActive
    ? {
        dsn: env.SENTRY_DSN,
        tracesSampleRate: 1.0,
        dataCollection: NO_PII_DATA_COLLECTION,
        debug: sentryDebug,
      }
    : undefined,
  // Loader, action and middleware spans, linked to the browser's trace (see sentry.client.ts)
  tracing: true,
} satisfies SentryServerEntryOption;
