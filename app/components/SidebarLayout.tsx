import { NavLink, Outlet } from "react-router";

export type SidebarLink = {
  to: string;
  label: string;
  end?: boolean;
};

/**
 * The sidebar-nav + <Outlet> shell shared by admin.tsx and
 * my-account-layout.tsx — same layout, different title and link list.
 */
export function SidebarLayout({
  title,
  links,
}: {
  title: string;
  links: SidebarLink[];
}) {
  return (
    <div className="max-w-[80rem] mx-auto px-4 md:px-8 flex flex-col md:flex-row gap-4 md:gap-8">
      <nav className="shrink-0 border-b md:border-b-0 md:border-r border-gray-200 pb-4 md:pb-0 md:pr-8 md:w-48">
        <h2 className="font-bold text-lg mb-2 md:mb-4">{title}</h2>
        <ul className="flex flex-row md:flex-col gap-4 md:gap-0">
          {links.map((link) => (
            <li key={link.to}>
              <NavLink
                to={link.to}
                end={link.end}
                className={({ isActive }) =>
                  isActive ? "font-bold" : "hover:underline"
                }
              >
                {link.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      {/* min-w-0: a flex child won't shrink below its content otherwise, so one
          wide thing (a code editor's long line, a table) would stretch the
          whole page instead of scrolling inside itself. */}
      <div className="flex-1 min-w-0">
        <Outlet />
      </div>
    </div>
  );
}
