import { Box } from "~/components/ui/Box";
import { Heading2 } from "~/components/ui/Typography";
import type { AttendanceHistory } from "~/lib/events/attendanceHistory";

const ROWS: { key: keyof AttendanceHistory; label: string }[] = [
  { key: "rsvps", label: "RSVPs" },
  { key: "attended", label: "Attended" },
  { key: "noShows", label: "No-shows" },
  { key: "notComing", label: "Not coming" },
  { key: "waitlisted", label: "Waitlisted" },
  { key: "cancelled", label: "Cancelled" },
];

/**
 * A member's attendance across this site's events (#477), shown to
 * organizers only — the loader never sends the counts to anyone else.
 */
export function AttendanceHistorySection({
  history,
}: {
  history: AttendanceHistory;
}) {
  return (
    <Box className="mb-6" aria-label="Attendance history">
      <Heading2>Attendance history</Heading2>
      <p className="text-sm text-gray-600 mb-3">
        Only organizers can see this.
      </p>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-3">
        {ROWS.map(({ key, label }) => (
          <div key={key}>
            <dt className="text-sm text-gray-600">{label}</dt>
            <dd className="text-2xl font-bold">{history[key]}</dd>
          </div>
        ))}
      </dl>
    </Box>
  );
}
