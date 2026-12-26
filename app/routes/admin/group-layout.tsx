import { NavLink, Outlet, useLocation } from "react-router";
import { adminGroups } from "~/components/adminNavigation";
import { getAbility } from "~/lib/ability.server";
import type { Route } from "./+types/group-layout";

// The tab bar over one group of admin sections. Access is still checked by
// each section's own layout.
export async function loader({ context }: Route.LoaderArgs) {
  return { groups: adminGroups(await getAbility(context)) };
}

export default function AdminGroupLayout({ loaderData }: Route.ComponentProps) {
  const { pathname } = useLocation();
  const group = loaderData.groups.find(
    ({ base }) => pathname === base || pathname.startsWith(`${base}/`),
  );

  return (
    <div className="space-y-8">
      {group && (
        <nav aria-label={group.title} className="border-b border-gray-200">
          <ul className="flex flex-wrap gap-x-6">
            {group.tabs.map((tab) => (
              <li key={tab.path}>
                <NavLink
                  to={tab.path}
                  end={tab.end}
                  className={({ isActive }) =>
                    `inline-block pb-2 border-b-2 ${
                      isActive
                        ? "border-black font-bold"
                        : "border-transparent hover:border-gray-300"
                    }`
                  }
                >
                  {tab.title}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      )}
      <Outlet />
    </div>
  );
}
