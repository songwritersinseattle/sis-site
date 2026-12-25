import { appServer } from "@ballast-js/app/server";
import transforms from "virtual:ballast/server";
import { errors } from "~/lib/errors";

// The plugins in ballast.config.ts add to this: Sentry's settings are in sentry.server.ts.
// Take all three: `instrumentations` holds each response until the report is sent, before the Lambda can freeze.
const server = appServer({ errors, transforms });

export const { handleError, instrumentations, streamTimeout } = server;
export default server.handleRequest;
