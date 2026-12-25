import { noAuthMiddleware } from "~/lib/auth-middleware";
import SignupUI from "~/components/auth/SignupUI";
import { env } from "~/lib/env";
import { Route } from "./+types/signup";

export const middleware = [noAuthMiddleware];

export function meta() {
  return [
    { title: "Create an account – Songwriters in Seattle" },
    { name: "robots", content: "noindex" },
  ];
}

export async function loader(_loaderArgs: Route.LoaderArgs) {
  return {
    turnstileSiteKey: env.TURNSTILE_SITE_KEY ?? null,
    hasFacebook: Boolean(env.AUTH_FACEBOOK_ID && env.AUTH_FACEBOOK_SECRET),
    hasApple: Boolean(env.AUTH_APPLE_ID && env.AUTH_APPLE_SECRET),
  };
}

export default function Signup({ loaderData }: Route.ComponentProps) {
  return (
    <SignupUI
      turnstileSiteKey={loaderData.turnstileSiteKey}
      hasFacebook={loaderData.hasFacebook}
      hasApple={loaderData.hasApple}
    />
  );
}
