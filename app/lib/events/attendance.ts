export const ATTENDANCE_VALUES = ["attended", "no_show", "not_coming"] as const;
export type Attendance = (typeof ATTENDANCE_VALUES)[number];

export function isAttendance(value: unknown): value is Attendance {
  return (ATTENDANCE_VALUES as readonly unknown[]).includes(value);
}
