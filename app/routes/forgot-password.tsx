import { noAuthMiddleware } from "~/lib/auth-middleware";
import ForgotPasswordUI from "~/components/auth/ForgotPasswordUI";

export const middleware = [noAuthMiddleware];

export function meta() {
  return [
    { title: "Reset your password – Songwriters in Seattle" },
    { name: "robots", content: "noindex" },
  ];
}

export default function ForgotPassword() {
  return <ForgotPasswordUI />;
}
