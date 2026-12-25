// Paths a signed-in user with an incomplete account-setup flow is never
// redirected away from: the setup route itself, and /logout (otherwise an
// incomplete user could never sign out). Shared between accountSetupMiddleware
// (~/lib/auth-middleware, server-only) and the client-side redirect in
// root.tsx (see AccountSetupRedirect) —
// kept in its own module, rather than exported from auth-middleware.ts,
// so the client bundle doesn't have to pull in that file's auth.server import.
export const ACCOUNT_SETUP_EXEMPT_PATHS = ["/account-setup", "/logout"];
