import { createErrorReporter } from "@ballast-js/errors";

/**
 * Where the app reports errors, so that code doesn't name a tracker. Each
 * process picks one at startup, since they use different Sentry SDKs: the web
 * server in app/sentry.server.ts, the other Lambdas in app/sentry.lambda.ts.
 * Until then (local development, tests, the browser), reports go to the console.
 */
export const errors = createErrorReporter();
