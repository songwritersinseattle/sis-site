import { auth } from "~/lib/auth.server";
import { Route } from "./+types/auth";

// better-auth's /verify-email endpoint (used for email-change confirmation,
// among other things) only knows how to report an error as a page the user
// can read when a callbackURL is present — it redirects to
// `${callbackURL}?error=<code>`. Without one, it falls back to returning a
// raw JSON error response instead of a page. We always send a callbackURL
// when we generate these links (see auth.server.tsx), but an email
// link-tracking rewrite (e.g. SES click tracking) or a mail client's link
// scanner can still drop query params in transit, so backfill a default
// here as a last resort.
const VERIFY_EMAIL_PATH = "/api/auth/verify-email";
const DEFAULT_VERIFY_EMAIL_CALLBACK_URL = "/my-account/security";

function withDefaultVerifyEmailCallbackURL(request: Request): Request {
  const url = new URL(request.url);
  if (
    url.pathname === VERIFY_EMAIL_PATH &&
    !url.searchParams.has("callbackURL")
  ) {
    url.searchParams.set("callbackURL", DEFAULT_VERIFY_EMAIL_CALLBACK_URL);
    return new Request(url, request);
  }
  return request;
}

// Handle GET requests to Better Auth endpoints
export async function loader({ request }: Route.LoaderArgs) {
  return auth.handler(withDefaultVerifyEmailCallbackURL(request));
}

// Handle POST and other requests to Better Auth endpoints
export async function action({ request }: Route.ActionArgs) {
  return auth.handler(request);
}
