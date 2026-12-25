import { readDbContext } from "~/lib/db-context";
import { userContext } from "~/lib/auth-context";
import { getAbility } from "~/lib/ability.server";
import { manageEventContext } from "~/lib/events/manageEventContext";
import {
  addEventHost,
  getEventHosts,
  removeEventHost,
} from "~/lib/events/hosts.server";
import {
  addGrantAction,
  getScopedCapabilityGrantsTable,
  parseCapabilities,
  removeGrantAction,
} from "~/lib/events/capabilityGrants.server";
import { CapabilityGrantsTable } from "~/components/CapabilityGrantsTable";
import { HostsPanel } from "~/components/events/HostsPanel";
import { Route } from "./+types/access";
import { findCategoryById } from "~/lib/repositories/eventCategories.server";

export async function loader({ context }: Route.LoaderArgs) {
  const db = context.get(readDbContext);
  const { event, effective, canManageGrants } =
    context.get(manageEventContext)!;
  const currentUser = context.get(userContext)!;

  const hosts = await getEventHosts(event.id);
  const grantRows = canManageGrants
    ? await getScopedCapabilityGrantsTable("event", event.id)
    : [];
  const category = effective.categoryId
    ? await findCategoryById(db, effective.categoryId)
    : null;

  return {
    hosts,
    currentUserId: currentUser.id,
    canManageGrants,
    grantRows,
    hostReviewDefault: category?.hostReviewDefault ?? "allowed",
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const { event } = context.get(manageEventContext)!;
  const eventId = event.id;
  const formData = await request.formData();
  const actionType = formData.get("_action") as string;

  switch (actionType) {
    case "addHost": {
      const userId = formData.get("userId") as string | null;
      const target = userId
        ? { userId }
        : { email: formData.get("email") as string };
      return addEventHost(eventId, target);
    }

    case "removeHost": {
      const userId = formData.get("userId") as string;
      return removeEventHost(eventId, userId);
    }

    case "addGrant": {
      const userId = formData.get("userId") as string | null;
      const target = userId
        ? { userId }
        : { email: formData.get("email") as string };
      const capabilities = parseCapabilities(formData.get("capability"));
      return addGrantAction(
        "event",
        eventId,
        target,
        capabilities,
        await getAbility(context),
      );
    }

    case "removeGrant":
      return removeGrantAction(
        Number(formData.get("grantId")),
        await getAbility(context),
      );

    default:
      throw new Response("Bad Request", { status: 400 });
  }
}

export default function AccessTab({ loaderData }: Route.ComponentProps) {
  const {
    hosts,
    currentUserId,
    canManageGrants,
    grantRows,
    hostReviewDefault,
  } = loaderData;

  return (
    <>
      <HostsPanel scope="event" hosts={hosts} currentUserId={currentUserId} />

      {canManageGrants && (
        <CapabilityGrantsTable
          title="Permissions"
          description={
            hostReviewDefault === "allowed"
              ? "This event's category lets hosts approve/reject applications by default — grant Review here to let someone do that without being a host. Manage lets someone edit this event, view RSVPs, cancel it, and manage its own hosts/grants."
              : "This event's category requires the Review permission to approve/reject applications — hosts can't review unless granted here. Manage lets someone edit this event, view RSVPs, cancel it, and manage its own hosts/grants."
          }
          rows={grantRows}
          addFieldLabel="Add person"
          applicationsPossessive="this event's"
          manageSubject="this event"
        />
      )}
    </>
  );
}
