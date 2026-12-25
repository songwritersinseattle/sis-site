import { Outlet } from "react-router";
import { requireCanAllMiddleware } from "~/lib/auth-middleware";

export const middleware = [requireCanAllMiddleware("manage", "Post")];

export default function PostsLayout() {
  return <Outlet />;
}
