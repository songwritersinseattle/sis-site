import type { Attendance } from "./attendance";

/** Check-in mode opens this long before an event starts (#474). */
export const CHECK_IN_LEAD_MS = 60 * 60 * 1000;

/**
 * When check-in opens for an event. There's deliberately no matching
 * cutoff: Meetup's 24-hour limit only applies to QR scanning, and manual
 * edits stay open afterward (#474).
 */
export function checkInOpensAt(startsAt: Date): Date {
  return new Date(startsAt.getTime() - CHECK_IN_LEAD_MS);
}

export function isCheckInOpen(startsAt: Date, now: Date = new Date()): boolean {
  return now.getTime() >= checkInOpensAt(startsAt).getTime();
}

export type CheckInTab = "all" | "checked_in" | "not_checked_in" | "absent";

export type CheckInAttendee = {
  registrationId: number;
  name: string;
  tierName: string;
  attendance: Attendance | null;
};

/**
 * Which tabs an attendee appears on: "Not checked in" is everyone with
 * nothing recorded yet, "Absent" folds no-shows and people who said they
 * weren't coming together.
 */
export function matchesCheckInTab(
  attendee: Pick<CheckInAttendee, "attendance">,
  tab: CheckInTab,
): boolean {
  switch (tab) {
    case "all":
      return true;
    case "checked_in":
      return attendee.attendance === "attended";
    case "not_checked_in":
      return attendee.attendance === null;
    case "absent":
      return (
        attendee.attendance === "no_show" ||
        attendee.attendance === "not_coming"
      );
  }
}
