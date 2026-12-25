import { requireAuthMiddleware } from "~/lib/auth-middleware";
import { SidebarLayout } from "~/components/SidebarLayout";

export const middleware = [requireAuthMiddleware];

export function meta() {
  return [
    { title: "My account – Songwriters in Seattle" },
    { name: "robots", content: "noindex" },
  ];
}

export default function MyAccountLayout() {
  return (
    <SidebarLayout
      title="My Account"
      links={[
        { to: "/my-account", label: "Profile", end: true },
        { to: "/my-account/security", label: "Security" },
        { to: "/my-account/announcements", label: "Announcements" },
        { to: "/my-account/payments", label: "Payments" },
      ]}
    />
  );
}
