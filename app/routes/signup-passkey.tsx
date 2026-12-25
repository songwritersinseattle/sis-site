import { noAuthMiddleware } from "~/lib/auth-middleware";
import SignupPasskeyUI from "~/components/auth/SignupPasskeyUI";
import { env } from "~/lib/env";
import { Route } from "./+types/signup-passkey";

export const middleware = [noAuthMiddleware];

export function meta() {
  return [
    { title: "Sign up with a passkey – Songwriters in Seattle" },
    { name: "robots", content: "noindex" },
  ];
}

export async function loader(_loaderArgs: Route.LoaderArgs) {
  return { turnstileSiteKey: env.TURNSTILE_SITE_KEY ?? null };
}

export default function SignupPasskey({ loaderData }: Route.ComponentProps) {
  return <SignupPasskeyUI turnstileSiteKey={loaderData.turnstileSiteKey} />;
}
