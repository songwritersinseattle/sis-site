/**
 * What the Sentry SDKs may collect: nothing personal. Shared by every
 * `Sentry.init` (the browser, the sis-site server, and the standalone
 * Lambda handlers) so they can't drift apart.
 *
 * Sentry 11 replaced `sendDefaultPii` with `dataCollection`, and leaving it
 * unset now collects cookies, HTTP bodies, user info and database query data.
 * Until then we never set `sendDefaultPii`, i.e. collected none of that, and
 * this keeps it that way. It's the baseline from Sentry's v10 → v11 migration
 * guide for `sendDefaultPii: false`, plus the keys that guide leaves out
 * (`stackFrameVariables`, `mcp`) set to off.
 *
 * The header and query-string deny-list drops the forwarding / client-IP /
 * user-identifying names, as `sendDefaultPii: false` used to.
 */
const IDENTIFYING_NAMES = ["forwarded", "-ip", "remote-", "via", "-user"];

export const NO_PII_DATA_COLLECTION = {
  userInfo: false,
  cookies: false,
  httpHeaders: {
    request: { deny: IDENTIFYING_NAMES },
    response: { deny: IDENTIFYING_NAMES },
  },
  httpBodies: [],
  urlQueryParams: { deny: IDENTIFYING_NAMES },
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
};
