import { describe, it, expect } from "vitest";
import {
  checkInOpensAt,
  isCheckInOpen,
  matchesCheckInTab,
} from "~/lib/events/checkIn";

const startsAt = new Date("2026-06-13T19:00:00-07:00");

describe("isCheckInOpen", () => {
  it("opens exactly one hour before the event", () => {
    expect(checkInOpensAt(startsAt)).toEqual(
      new Date("2026-06-13T18:00:00-07:00"),
    );
    expect(isCheckInOpen(startsAt, new Date("2026-06-13T17:59:59-07:00"))).toBe(
      false,
    );
    expect(isCheckInOpen(startsAt, new Date("2026-06-13T18:00:00-07:00"))).toBe(
      true,
    );
  });

  it("never closes", () => {
    expect(isCheckInOpen(startsAt, new Date("2026-07-20T00:00:00-07:00"))).toBe(
      true,
    );
  });
});

describe("matchesCheckInTab", () => {
  it("sorts attendance into tabs", () => {
    expect(matchesCheckInTab({ attendance: "attended" }, "checked_in")).toBe(
      true,
    );
    expect(matchesCheckInTab({ attendance: null }, "not_checked_in")).toBe(
      true,
    );
    expect(matchesCheckInTab({ attendance: "no_show" }, "absent")).toBe(true);
    expect(matchesCheckInTab({ attendance: "not_coming" }, "absent")).toBe(
      true,
    );
    expect(matchesCheckInTab({ attendance: "attended" }, "absent")).toBe(false);
    expect(matchesCheckInTab({ attendance: null }, "checked_in")).toBe(false);
    expect(matchesCheckInTab({ attendance: null }, "all")).toBe(true);
  });
});
