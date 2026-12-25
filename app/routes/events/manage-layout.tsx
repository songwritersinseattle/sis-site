import { NavLink, Outlet } from "react-router";
import { manageEventContext } from "~/lib/events/manageEventContext";
import { manageEventMiddleware } from "~/lib/events/manageEventMiddleware.server";
import { Heading1 } from "~/components/ui/Typography";
import { Breadcrumbs } from "~/components/ui/Breadcrumbs";
import { HiddenEventNotice } from "~/components/events/HiddenEventNotice";
import { Route } from "./+types/manage-layout";

export const middleware = [manageEventMiddleware];

export function loader({ context }: Route.LoaderArgs) {
  const { event, effective } = context.get(manageEventContext)!;
  return {
    eventId: event.id,
    title: effective.title ?? "Event",
    isPublic: event.isPublic,
  };
}

const TABS = [
  { to: "", label: "Edit", end: true },
  { to: "/registration", label: "Registration" },
  { to: "/attendees", label: "Attendees" },
  { to: "/check-in", label: "Check-in" },
  { to: "/publish", label: "Publish" },
  { to: "/access", label: "Hosts & access" },
];

export default function ManageEventLayout({
  loaderData,
}: Route.ComponentProps) {
  const { eventId, title, isPublic } = loaderData;
  const base = `/events/${eventId}/manage`;

  return (
    <div className="max-w-[80rem] ml-auto mr-auto space-y-8">
      <Breadcrumbs
        items={[
          { label: "Events", to: "/events" },
          { label: title, to: `/events/${eventId}` },
          { label: "Manage" },
        ]}
      />

      <Heading1>Manage: {title}</Heading1>

      {!isPublic && <HiddenEventNotice eventId={eventId} />}

      <nav className="border-b border-gray-200">
        <ul className="flex gap-6">
          {TABS.map((tab) => (
            <li key={tab.to}>
              <NavLink
                to={`${base}${tab.to}`}
                end={tab.end}
                className={({ isActive }) =>
                  `inline-block pb-2 border-b-2 ${
                    isActive
                      ? "border-black font-bold"
                      : "border-transparent hover:border-gray-300"
                  }`
                }
              >
                {tab.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      <Outlet />
    </div>
  );
}
