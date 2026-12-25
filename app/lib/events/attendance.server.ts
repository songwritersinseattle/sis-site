import { db, type DbOrTx, type ReadDb } from "~/lib/db";
import { buildEventAbility } from "~/lib/events/eventAbility.server";
import { isAnyHost } from "~/lib/events/hosts.server";
import type { UserLike } from "~/lib/abilities";
import { extendAbility, type AppAbility } from "~/lib/abilities";
import type { AttendanceHistory } from "./attendanceHistory";

import type { Attendance } from "./attendance";
import type { CheckInAttendee } from "./checkIn";
import {
  countHeldSpots,
  getEffectiveTierCapacity,
} from "~/lib/events/capacity.server";
import { registerMemberManually } from "~/lib/events/manualRegistration.server";
import {
  countByStatusAndAttendanceOfUser,
  findRegistrationById,
  listCheckInRows,
  updateRegistration,
} from "~/lib/repositories/registrations.server";

/**
 * Records (or, with `attendance: null`, clears) whether a confirmed
 * registration actually showed up (#473). Attendance only means something on
 * a "confirmed" row — the lifecycle `status` stays the source of truth for
 * everything else — so any other status is rejected rather than silently
 * stamping a cancelled or waitlisted row.
 *
 * Permission is managing the event (a `manage` ability on it): admins, an explicit manage_events grant, or
 * an event/series host.
 */
export async function setRegistrationAttendance(
  registrationId: number,
  attendance: Attendance | null,
  currentUser: UserLike & { id: string },
  dbOrTx: DbOrTx = db,
): Promise<{ ok: true } | { error: string }> {
  const reg = await findRegistrationById(dbOrTx, registrationId);
  if (!reg) return { error: "Registration not found" };

  const ability = await buildEventAbility(currentUser, reg.eventId, dbOrTx);
  if (!ability.canOne("manage", "Event", { id: reg.eventId })) {
    return { error: "Not authorized" };
  }
  if (reg.status !== "confirmed") {
    return {
      error: "Attendance can only be recorded on a confirmed registration",
    };
  }

  await updateRegistration(
    dbOrTx,
    registrationId,

    attendance === null
      ? {
          attendance: null,
          attendanceRecordedAt: null,
          attendanceRecordedBy: null,
        }
      : {
          attendance,
          attendanceRecordedAt: new Date(),
          attendanceRecordedBy: currentUser.id,
        },
  );
  return { ok: true };
}

/**
 * Everyone confirmed for an event across all its tiers, for the organizer
 * check-in list (#474). Waitlisted, awaiting-payment and cancelled rows
 * aren't expected to show up, so they're left out.
 */
export async function getCheckInList(
  eventId: number,
  dbOrTx: DbOrTx = db,
): Promise<CheckInAttendee[]> {
  const rows = await listCheckInRows(dbOrTx, eventId);
  return rows
    .map((row) => ({
      registrationId: row.id,
      name: row.user.name,
      tierName: row.tier.name,
      attendance: row.attendance,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Adds a member who showed up without RSVPing (#475): a normal confirmed
 * registration via the manual-registration flow (#369), checked in as
 * "attended" in the same transaction so a failure can't leave them
 * registered but unmarked.
 *
 * Capacity never blocks a walk-in — they're already standing there — but
 * `overCapacity` in the result lets the caller say so instead of letting it
 * pass silently. No payment is recorded and no "you've been registered"
 * notification goes out; both can be handled from the attendees tab if
 * needed.
 */
export async function addWalkIn(
  input: {
    eventId: number;
    tierId: number;
    seriesId: number | null;
    userId: string;
  },
  currentUser: UserLike & { id: string },
  dbOrTx: DbOrTx = db,
): Promise<{ ok: true; overCapacity: boolean } | { error: string }> {
  return dbOrTx.transaction(async (tx) => {
    const ability = await buildEventAbility(currentUser, input.eventId, tx);
    if (!ability.canOne("manage", "Event", { id: input.eventId })) {
      return { error: "Not authorized" };
    }

    const registered = await registerMemberManually(
      {
        ...input,
        recordedByUserId: currentUser.id,
        payment: null,
        overrideCapacity: true,
        notes: "Walk-in",
      },
      tx,
    );
    if ("error" in registered) return registered;

    const checkedIn = await setRegistrationAttendance(
      registered.registrationId,
      "attended",
      currentUser,
      tx,
    );
    if ("error" in checkedIn) {
      // Roll the whole walk-in back rather than leaving an unmarked row.
      throw new Error(checkedIn.error);
    }

    const capacity = await getEffectiveTierCapacity(
      input.eventId,
      input.tierId,
      input.seriesId,
      tx,
    );
    const held =
      capacity === null
        ? 0
        : await countHeldSpots(input.eventId, input.tierId, new Date(), tx);
    return {
      ok: true as const,
      overCapacity: capacity !== null && held > capacity,
    };
  });
}

/**
 * `base` plus, for anyone hosting an event or series, `read` of attendance
 * history (#477). Site-wide admins already have it from their roles — the
 * same trust tier api/user-search.ts uses. Not the member themself, and not
 * other members. It's not about one event, and "hosts anything" is a query,
 * so it's built here for the one route that needs it, not on every request.
 * Ask `canAll("read", "AttendanceHistory")`.
 */
export async function withAttendanceHistoryRules(
  base: AppAbility,
  viewer: { id: string } | null | undefined,
  dbOrTx: ReadDb = db,
): Promise<AppAbility> {
  if (!viewer || base.canAll("read", "AttendanceHistory")) return base;
  if (!(await isAnyHost(viewer.id, dbOrTx))) return base;
  return extendAbility(base, ({ can }) => {
    can("read", "AttendanceHistory");
  });
}

/**
 * Tallies a member's registrations across every event on this site (#477).
 * `rsvps` is everything currently confirmed, so it includes people later
 * marked attended, no-show or not coming; those three then break it down
 * further, and the gap is confirmed registrations nobody has recorded
 * attendance for yet.
 */
export async function getAttendanceHistory(
  userId: string,
  dbOrTx: ReadDb = db,
): Promise<AttendanceHistory> {
  const rows = await countByStatusAndAttendanceOfUser(dbOrTx, userId);

  const history: AttendanceHistory = {
    rsvps: 0,
    cancelled: 0,
    waitlisted: 0,
    attended: 0,
    noShows: 0,
    notComing: 0,
  };
  for (const row of rows) {
    if (row.status === "confirmed") {
      history.rsvps += row.count;
      if (row.attendance === "attended") history.attended += row.count;
      if (row.attendance === "no_show") history.noShows += row.count;
      if (row.attendance === "not_coming") history.notComing += row.count;
    } else if (row.status === "cancelled") {
      history.cancelled += row.count;
    } else if (row.status === "waitlisted") {
      history.waitlisted += row.count;
    }
  }
  return history;
}
