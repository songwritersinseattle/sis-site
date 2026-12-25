import { noAuthMiddleware } from "~/lib/auth-middleware";
import { env } from "~/lib/env";
import LoginUI from "~/components/auth/LoginUI";
import { Route } from "./+types/login";

export const middleware = [noAuthMiddleware];

export function meta() {
  return [
    { title: "Login – Songwriters in Seattle" },
    { name: "robots", content: "noindex" },
  ];
}

export async function loader(_loaderArgs: Route.LoaderArgs) {
  return {
    hasFacebook: Boolean(env.AUTH_FACEBOOK_ID && env.AUTH_FACEBOOK_SECRET),
    hasApple: Boolean(env.AUTH_APPLE_ID && env.AUTH_APPLE_SECRET),
  };
}

export default function Login({ loaderData }: Route.ComponentProps) {
  return (
    <LoginUI
      hasFacebook={loaderData.hasFacebook}
      hasApple={loaderData.hasApple}
    />
  );
}
