import { useEffect, useState } from "react";
import { useFetcher } from "react-router";
import clsx from "clsx";
import { userContext } from "~/lib/auth-context";
import { manageEventContext } from "~/lib/events/manageEventContext";
import {
  addWalkIn,
  getCheckInList,
  setRegistrationAttendance,
} from "~/lib/events/attendance.server";
import {
  countHeldSpots,
  getEffectiveTierCapacity,
} from "~/lib/events/capacity.server";
import { getPublicRegistrationTiers } from "~/lib/events/tiers.server";
import { useAppForm } from "~/lib/form-contexts";
import { Button } from "~/components/ui/Button";
import { isAttendance, type Attendance } from "~/lib/events/attendance";
import {
  checkInOpensAt,
  isCheckInOpen,
  matchesCheckInTab,
  type CheckInAttendee,
  type CheckInTab,
} from "~/lib/events/checkIn";
import { Heading2 } from "~/components/ui/Typography";
import { Route } from "./+types/check-in";

export async function loader({ context }: Route.LoaderArgs) {
  const { event, series, effective } = context.get(manageEventContext)!;

  // Walk-ins go onto a plain RSVP tier (no application step), same as the
  // attendees tab's "register a member" form (#369).
  const rsvpTiers = (
    await getPublicRegistrationTiers(effective.categoryId)
  ).filter((tier) => !tier.requiresApproval);
  const walkInTiers = await Promise.all(
    rsvpTiers.map(async (tier) => {
      const capacity = await getEffectiveTierCapacity(
        event.id,
        tier.id,
        series?.id ?? null,
      );
      const held =
        capacity === null
          ? 0
          : await countHeldSpots(event.id, tier.id, new Date());
      return {
        tierId: tier.id,
        name: tier.name,
        overBy: capacity !== null && held > capacity ? held - capacity : 0,
      };
    }),
  );

  return {
    walkInTiers,
    attendees: await getCheckInList(event.id),
    checkInOpensAt: checkInOpensAt(event.startsAt).toISOString(),
    timeZone: event.timeZone,
    isOpen: isCheckInOpen(event.startsAt),
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const { event, series, effective } = context.get(manageEventContext)!;
  const currentUser = context.get(userContext)!;
  const formData = await request.formData();

  if (!isCheckInOpen(event.startsAt)) {
    return { error: "Check-in hasn't opened yet" };
  }

  switch (formData.get("_action")) {
    case "addWalkIn": {
      const userId = formData.get("userId");
      if (typeof userId !== "string" || userId === "") {
        return { error: "Choose a member to add" };
      }
      // tierId arrives from the client; re-validate it against this event's
      // own plain RSVP tiers, same as the attendees tab does.
      const tierId = Number(formData.get("tierId"));
      const publicTiers = await getPublicRegistrationTiers(
        effective.categoryId,
      );
      if (!publicTiers.some((t) => t.id === tierId && !t.requiresApproval)) {
        return { error: "That registration tier isn't part of this event" };
      }
      return addWalkIn(
        { eventId: event.id, tierId, seriesId: series?.id ?? null, userId },
        currentUser,
      );
    }

    case "setAttendance": {
      const registrationId = Number(formData.get("registrationId"));
      const raw = formData.get("attendance");
      // An empty value clears what was recorded.
      const attendance: Attendance | null =
        raw === "" ? null : (raw as Attendance);
      if (
        !Number.isInteger(registrationId) ||
        (attendance !== null && !isAttendance(attendance))
      ) {
        throw new Response("Bad Request", { status: 400 });
      }
      const list = await getCheckInList(event.id);
      if (!list.some((a) => a.registrationId === registrationId)) {
        throw new Response("Not Found", { status: 404 });
      }
      return setRegistrationAttendance(registrationId, attendance, currentUser);
    }

    default:
      throw new Response("Bad Request", { status: 400 });
  }
}

const TABS: { id: CheckInTab; label: string }[] = [
  { id: "all", label: "Attendees" },
  { id: "checked_in", label: "Checked in" },
  { id: "not_checked_in", label: "Not checked in" },
  { id: "absent", label: "Absent" },
];

const ACTIONS: { value: Attendance; label: string; activeClass: string }[] = [
  { value: "attended", label: "Check in", activeClass: "bg-green-700" },
  { value: "no_show", label: "No-show", activeClass: "bg-red-700" },
  { value: "not_coming", label: "Not coming", activeClass: "bg-gray-600" },
];

export default function CheckInTab({ loaderData }: Route.ComponentProps) {
  const {
    attendees,
    walkInTiers,
    isOpen,
    checkInOpensAt: opensAt,
    timeZone,
  } = loaderData;
  const [tab, setTab] = useState<CheckInTab>("all");
  const [search, setSearch] = useState("");

  const query = search.trim().toLowerCase();
  const visible = attendees.filter(
    (a) =>
      matchesCheckInTab(a, tab) &&
      (query === "" || a.name.toLowerCase().includes(query)),
  );

  return (
    <div className="space-y-4">
      <Heading2>Check-in</Heading2>

      {!isOpen && (
        <CheckInNotOpenNotice opensAt={new Date(opensAt)} timeZone={timeZone} />
      )}

      {walkInTiers
        .filter((tier) => tier.overBy > 0)
        .map((tier) => (
          <p key={tier.tierId} className="rounded bg-yellow-100 p-3">
            {walkInTiers.length > 1 ? `${tier.name} is` : "This event is"} over
            capacity by {tier.overBy}.
          </p>
        ))}

      {isOpen && walkInTiers.length > 0 && (
        <WalkInSection tiers={walkInTiers} />
      )}

      <div role="tablist" className="flex flex-wrap gap-2">
        {TABS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={clsx(
              "rounded-full border-2 border-almost-black px-4 py-1.5 text-sm hover:cursor-pointer",
              tab === id && "bg-almost-black text-white",
            )}
          >
            {label} ({attendees.filter((a) => matchesCheckInTab(a, id)).length})
          </button>
        ))}
      </div>

      <input
        type="search"
        aria-label="Search attendees"
        placeholder="Search by name"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className="w-full rounded border border-gray-300 px-3 py-2"
      />

      {visible.length === 0 ? (
        <p className="text-gray-600">No one to show here.</p>
      ) : (
        <ul className="divide-y divide-gray-200">
          {visible.map((attendee) => (
            <AttendeeRow
              key={attendee.registrationId}
              attendee={attendee}
              disabled={!isOpen}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function CheckInNotOpenNotice({
  opensAt,
  timeZone,
}: {
  opensAt: Date;
  timeZone: string;
}) {
  const when = new Intl.DateTimeFormat("en-US", {
    dateStyle: "full",
    timeStyle: "short",
    timeZone,
  }).format(opensAt);
  return <p className="rounded bg-gray-100 p-3">Check-in opens {when}.</p>;
}

function AttendeeRow({
  attendee,
  disabled,
}: {
  attendee: CheckInAttendee;
  disabled: boolean;
}) {
  const fetcher = useFetcher<{ error?: string }>();
  // Show the tapped status right away rather than waiting on the revalidation.
  const pending = fetcher.formData?.get("attendance");
  const current =
    pending === undefined || pending === null
      ? attendee.attendance
      : pending === ""
        ? null
        : (pending as Attendance);

  return (
    <li className="py-3 space-y-2">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-bold">{attendee.name}</span>
        <span className="text-sm text-gray-600">{attendee.tierName}</span>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {ACTIONS.map(({ value, label, activeClass }) => {
          const active = current === value;
          return (
            <fetcher.Form method="post" key={value}>
              <input type="hidden" name="_action" value="setAttendance" />
              <input
                type="hidden"
                name="registrationId"
                value={attendee.registrationId}
              />
              {/* Tapping the current status again undoes it. */}
              <input
                type="hidden"
                name="attendance"
                value={active ? "" : value}
              />
              <button
                type="submit"
                disabled={disabled}
                aria-pressed={active}
                className={clsx(
                  "w-full min-h-11 rounded-lg border-2 border-almost-black px-2 text-sm hover:cursor-pointer disabled:cursor-not-allowed disabled:opacity-50",
                  active && `${activeClass} border-transparent text-white`,
                )}
              >
                {label}
              </button>
            </fetcher.Form>
          );
        })}
      </div>
      {fetcher.data?.error && (
        <p role="alert" className="text-sm text-red-700">
          {fetcher.data.error}
        </p>
      )}
    </li>
  );
}

function WalkInSection({
  tiers,
}: {
  tiers: { tierId: number; name: string }[];
}) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      {open ? (
        <WalkInForm tiers={tiers} onDone={() => setOpen(false)} />
      ) : (
        <Button type="button" size="sm" onClick={() => setOpen(true)}>
          Add walk-in
        </Button>
      )}
    </div>
  );
}

/**
 * Adds a member who didn't RSVP and checks them in (#475). A TanStack form
 * holds just the member picker, mirrored into a hidden `userId` input, the
 * same shape as the attendees tab's RegisterMemberForm.
 */
function WalkInForm({
  tiers,
  onDone,
}: {
  tiers: { tierId: number; name: string }[];
  onDone: () => void;
}) {
  const fetcher = useFetcher<{
    ok?: boolean;
    overCapacity?: boolean;
    error?: string;
  }>();
  const memberForm = useAppForm({
    defaultValues: { userId: null as string | null },
  });

  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data?.ok) {
      memberForm.reset();
      onDone();
    }
  }, [fetcher.state, fetcher.data, memberForm, onDone]);

  return (
    <fetcher.Form method="post" className="space-y-3 rounded border p-3">
      <input type="hidden" name="_action" value="addWalkIn" />
      <memberForm.Subscribe
        selector={(state) => state.values.userId}
        children={(userId) => (
          <input type="hidden" name="userId" value={userId ?? ""} />
        )}
      />
      <memberForm.AppField
        name="userId"
        children={(field) => <field.UserPickerField label="Member *" />}
      />
      {tiers.length > 1 ? (
        <label className="block text-sm font-bold">
          Tier
          <select
            name="tierId"
            className="mt-1 block w-full border-2 border-black bg-white p-2 font-normal"
          >
            {tiers.map((tier) => (
              <option key={tier.tierId} value={tier.tierId}>
                {tier.name}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <input type="hidden" name="tierId" value={tiers[0].tierId} />
      )}
      <div className="flex items-center gap-3">
        <memberForm.Subscribe
          selector={(state) => state.values.userId === null}
          children={(noMember) => (
            <Button
              type="submit"
              size="sm"
              disabled={noMember || fetcher.state !== "idle"}
            >
              {fetcher.state !== "idle" ? "Adding…" : "Add and check in"}
            </Button>
          )}
        />
        <Button type="button" size="sm" variant="outline" onClick={onDone}>
          Cancel
        </Button>
      </div>
      {fetcher.state === "idle" && fetcher.data?.error && (
        <p role="alert" className="text-sm text-red-700">
          {fetcher.data.error}
        </p>
      )}
    </fetcher.Form>
  );
}
