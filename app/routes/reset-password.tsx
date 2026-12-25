import { noAuthMiddleware } from "~/lib/auth-middleware";
import ResetPasswordUI from "~/components/auth/ResetPasswordUI";

export const middleware = [noAuthMiddleware];

export function meta() {
  return [
    { title: "Reset your password – Songwriters in Seattle" },
    { name: "robots", content: "noindex" },
  ];
}

export default function ResetPassword() {
  return <ResetPasswordUI />;
}
