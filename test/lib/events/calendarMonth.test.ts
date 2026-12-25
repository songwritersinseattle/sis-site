import { describe, it, expect } from "vitest";
import {
  CALENDAR_MONTH_PATTERN,
  addMonths,
  monthFromRequest,
  monthOfDate,
  weeksOfMonth,
} from "~/lib/events/calendarMonth";

describe("addMonths", () => {
  it("steps forward and back, crossing year boundaries", () => {
    expect(addMonths("2026-10", 1)).toBe("2026-11");
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2026-01", -1)).toBe("2025-12");
    expect(addMonths("2026-01", -2)).toBe("2025-11");
    expect(addMonths("2026-05", 0)).toBe("2026-05");
    expect(addMonths("2026-05", 24)).toBe("2028-05");
  });
});

describe("monthOfDate", () => {
  it("takes the month off a YYYY-MM-DD date", () => {
    expect(monthOfDate("2026-10-25")).toBe("2026-10");
  });
});

describe("CALENDAR_MONTH_PATTERN", () => {
  it("accepts YYYY-MM only", () => {
    expect(CALENDAR_MONTH_PATTERN.test("2026-10")).toBe(true);
    expect(CALENDAR_MONTH_PATTERN.test("2026-13")).toBe(false);
    expect(CALENDAR_MONTH_PATTERN.test("2026-1")).toBe(false);
    expect(CALENDAR_MONTH_PATTERN.test("2026-10-01")).toBe(false);
  });
});

describe("monthFromRequest", () => {
  const from = (search: string) =>
    monthFromRequest(
      new Request(`http://localhost/events${search}`),
      "2026-05",
    );

  it("reads ?month=, falling back when it's missing or malformed", () => {
    expect(from("?month=2020-11")).toBe("2020-11");
    expect(from("")).toBe("2026-05");
    expect(from("?month=nope")).toBe("2026-05");
  });
});

describe("weeksOfMonth", () => {
  it("lays the month out in Sunday-first weeks, filled out with neighboring days", () => {
    // October 2026 starts on a Thursday and ends on a Saturday.
    const weeks = weeksOfMonth("2026-10");

    expect(weeks).toHaveLength(5);
    expect(weeks.every((week) => week.length === 7)).toBe(true);
    expect(weeks[0]).toEqual([
      "2026-09-27",
      "2026-09-28",
      "2026-09-29",
      "2026-09-30",
      "2026-10-01",
      "2026-10-02",
      "2026-10-03",
    ]);
    expect(weeks[4][6]).toBe("2026-10-31");
  });

  it("takes only as many weeks as the month needs", () => {
    expect(weeksOfMonth("2026-02")).toHaveLength(4);
    expect(weeksOfMonth("2026-08")).toHaveLength(6);
  });
});
