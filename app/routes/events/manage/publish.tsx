import { useState } from "react";
import { useFetcher } from "react-router";
import { manageEventContext } from "~/lib/events/manageEventContext";
import {
  announceEvent,
  setEventRegistrationOpen,
  setEventVisibility,
} from "~/lib/events/eventPublishing.server";
import { Button } from "~/components/ui/Button";
import { ConfirmDialog } from "~/components/ui/ConfirmDialog";
import { Heading2 } from "~/components/ui/Typography";
import { CrossPromotionSection } from "../components/CrossPromotionSection";
import { Route } from "./+types/publish";

export function loader({ context, request }: Route.LoaderArgs) {
  const { event, effective, canManageGrants } =
    context.get(manageEventContext)!;
  return {
    isPublic: event.isPublic,
    registrationOpen: event.registrationOpen,
    status: event.status,
    announcedAt: event.newEventAnnouncedAt,
    canManageGrants,
    crossPostTitle: effective.title ?? "Event",
    description: event.description,
    eventUrl: `${new URL(request.url).origin}/events/${event.id}`,
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const { event } = context.get(manageEventContext)!;
  const eventId = event.id;
  const formData = await request.formData();
  const actionType = formData.get("_action") as string;

  switch (actionType) {
    case "setVisibility": {
      await setEventVisibility(eventId, formData.get("isPublic") === "true");
      return { ok: true };
    }

    case "setEventRegistrationOpen": {
      await setEventRegistrationOpen(
        eventId,
        formData.get("registrationOpen") === "true",
      );
      return { ok: true };
    }

    case "announceEvent":
      return announceEvent(event);

    default:
      throw new Response("Bad Request", { status: 400 });
  }
}

export default function PublishTab({ loaderData }: Route.ComponentProps) {
  const {
    isPublic,
    registrationOpen,
    status,
    announcedAt,
    canManageGrants,
    crossPostTitle,
    description,
    eventUrl,
  } = loaderData;
  return (
    <>
      <VisibilitySection isPublic={isPublic} />
      <RegistrationOpenSection registrationOpen={registrationOpen} />
      <AnnounceEventSection
        isPublic={isPublic}
        status={status}
        announcedAt={announcedAt}
      />
      {canManageGrants && (
        <CrossPromotionSection
          title={crossPostTitle}
          description={description}
          eventUrl={eventUrl}
        />
      )}
    </>
  );
}

function VisibilitySection({ isPublic }: { isPublic: boolean }) {
  const fetcher = useFetcher<{ ok: boolean }>();
  const [confirming, setConfirming] = useState(false);

  return (
    <section>
      <Heading2 className="mb-4">Visibility</Heading2>
      <p className="text-gray-600 mb-4">
        {isPublic
          ? "This event is public — anyone can see it on the site."
          : "This event is hidden from the public site while you're still finalizing details — you (and other hosts/admins) can still see and edit it, including via a direct link."}
      </p>
      <Button
        type="button"
        disabled={fetcher.state !== "idle"}
        onClick={() => setConfirming(true)}
      >
        {isPublic ? "Hide this event" : "Publish this event"}
      </Button>
      <ConfirmDialog
        open={confirming}
        onOpenChange={(open) => !open && setConfirming(false)}
        title={isPublic ? "Hide this event?" : "Publish this event?"}
        description={
          isPublic
            ? "This event will no longer be visible on the public site. Hosts and admins can still see and edit it, including via a direct link."
            : "This event will become visible to anyone on the public site."
        }
        confirmLabel={isPublic ? "Hide event" : "Publish event"}
        onConfirm={async () => {
          await fetcher.submit(
            { _action: "setVisibility", isPublic: isPublic ? "false" : "true" },
            { method: "post" },
          );
        }}
      />
    </section>
  );
}

function RegistrationOpenSection({
  registrationOpen,
}: {
  registrationOpen: boolean;
}) {
  const fetcher = useFetcher<{ ok: boolean }>();
  const [confirming, setConfirming] = useState(false);

  return (
    <section>
      <Heading2 className="mb-4">Registration</Heading2>
      <p className="text-gray-600 mb-4">
        {registrationOpen
          ? "Registration is open. Closing it overrides any per-tier settings on the Registration tab."
          : "Registration is closed for the whole event, overriding any per-tier settings on the Registration tab."}
      </p>
      <Button
        type="button"
        disabled={fetcher.state !== "idle"}
        onClick={() => setConfirming(true)}
      >
        {registrationOpen ? "Close registration" : "Open registration"}
      </Button>
      <ConfirmDialog
        open={confirming}
        onOpenChange={(open) => !open && setConfirming(false)}
        title={registrationOpen ? "Close registration?" : "Open registration?"}
        description={
          registrationOpen
            ? "This closes registration for the whole event, overriding any per-tier settings on the Registration tab."
            : "This opens registration for the whole event, overriding any per-tier settings on the Registration tab."
        }
        confirmLabel={
          registrationOpen ? "Close registration" : "Open registration"
        }
        onConfirm={async () => {
          await fetcher.submit(
            {
              _action: "setEventRegistrationOpen",
              registrationOpen: registrationOpen ? "false" : "true",
            },
            { method: "post" },
          );
        }}
      />
    </section>
  );
}

function AnnounceEventSection({
  isPublic,
  status,
  announcedAt,
}: {
  isPublic: boolean;
  status: string;
  announcedAt: Date | null;
}) {
  const fetcher = useFetcher<{ ok?: boolean; error?: string }>();
  const [confirming, setConfirming] = useState(false);

  if (announcedAt) {
    return (
      <section>
        <Heading2 className="mb-4">Announce event</Heading2>
        <p className="text-gray-600">
          Announced on {announcedAt.toLocaleDateString()} — opted-in members
          were emailed.
        </p>
      </section>
    );
  }

  if (!isPublic || status === "cancelled") {
    return (
      <section>
        <Heading2 className="mb-4">Announce event</Heading2>
        <p className="text-gray-600">
          {status === "cancelled"
            ? "This event has been cancelled and can't be announced."
            : "Make this event public above before announcing it."}
        </p>
      </section>
    );
  }

  return (
    <section>
      <Heading2 className="mb-4">Announce event</Heading2>
      <p className="text-gray-600 mb-4">
        Emails everyone who's opted in to "notify me about new events."
      </p>
      <Button
        type="button"
        disabled={fetcher.state !== "idle"}
        onClick={() => setConfirming(true)}
      >
        Announce this event
      </Button>
      {fetcher.state === "idle" && fetcher.data?.error && (
        <p className="text-red-600 text-sm mt-2">{fetcher.data.error}</p>
      )}
      <ConfirmDialog
        open={confirming}
        onOpenChange={(open) => !open && setConfirming(false)}
        title="Announce this event?"
        description="Every member who's opted in to new-event notifications will be emailed. This can't be undone."
        confirmLabel="Announce event"
        onConfirm={async () => {
          await fetcher.submit(
            { _action: "announceEvent" },
            { method: "post" },
          );
        }}
      />
    </section>
  );
}
