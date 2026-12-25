import type { SentryAppClientOptions } from "@ballast-js/errors/sentry/client";
import * as Sentry from "@sentry/react-router";
import { NO_PII_DATA_COLLECTION } from "~/lib/sentryDataCollection";

export default {
  sdk: Sentry,
  env: import.meta.env,
  // Page loads and navigations, continuing the server's trace (see sentry.server.ts)
  tracing: true,
  init: {
    integrations: [Sentry.replayIntegration()],
    replaysSessionSampleRate: 0.1,
    replaysOnErrorSampleRate: 1.0,
    dataCollection: NO_PII_DATA_COLLECTION,
  },
} satisfies SentryAppClientOptions;
