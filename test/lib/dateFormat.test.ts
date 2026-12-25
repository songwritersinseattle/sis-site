import { describe, it, expect } from "vitest";
import {
  formatEventDate,
  formatEventTime,
  todayInZone,
} from "~/lib/dateFormat";

describe("formatEventDate", () => {
  it("formats a date with weekday and year by default", () => {
    expect(formatEventDate("2026-06-13")).toBe("Saturday, June 13, 2026");
  });

  it("omits the year when year: false", () => {
    expect(formatEventDate("2026-06-13", { year: false })).toBe(
      "Saturday, June 13",
    );
  });

  it("omits the weekday when weekday: false", () => {
    expect(formatEventDate("2026-06-13", { weekday: false })).toBe(
      "June 13, 2026",
    );
  });

  it("omits both weekday and year when both are false", () => {
    expect(formatEventDate("2026-06-13", { weekday: false, year: false })).toBe(
      "June 13",
    );
  });

  // A naive `new Date("2026-06-13")` parse anchors to UTC midnight
  // (2026-06-13T00:00:00Z); reformatted in Pacific time (UTC-7/8) that
  // instant falls on June 12, not June 13. Formatting a calendar date must
  // not regress to that behavior.
  it("does not shift to the previous day when reformatted in Pacific time", () => {
    const naive = new Date("2026-06-13").toLocaleDateString("en-US", {
      day: "numeric",
      month: "long",
      timeZone: "America/Los_Angeles",
    });
    expect(naive).toBe("June 12"); // demonstrates the bug this module avoids
    expect(formatEventDate("2026-06-13", { weekday: false, year: false })).toBe(
      "June 13",
    );
  });
});

describe("formatEventTime", () => {
  it("formats a morning time", () => {
    expect(formatEventTime("09:30")).toBe("9:30 AM");
  });

  it("formats an evening time", () => {
    expect(formatEventTime("19:00")).toBe("7:00 PM");
  });

  it("formats noon as 12 PM", () => {
    expect(formatEventTime("12:00")).toBe("12:00 PM");
  });

  it("formats midnight as 12 AM", () => {
    expect(formatEventTime("00:00")).toBe("12:00 AM");
  });

  it("pads single-digit minutes", () => {
    expect(formatEventTime("14:05")).toBe("2:05 PM");
  });
});

describe("todayInZone in the default zone", () => {
  it("is still the same Pacific day at 7pm PDT, when UTC has already rolled over", () => {
    expect(todayInZone(undefined, new Date("2026-06-14T02:00:00Z"))).toBe(
      "2026-06-13",
    );
  });

  it("is still the same Pacific day at 7pm PST, when UTC has already rolled over", () => {
    expect(todayInZone(undefined, new Date("2026-01-14T03:00:00Z"))).toBe(
      "2026-01-13",
    );
  });

  it("rolls over at Pacific midnight", () => {
    expect(todayInZone(undefined, new Date("2026-06-14T06:59:59Z"))).toBe(
      "2026-06-13",
    );
    expect(todayInZone(undefined, new Date("2026-06-14T07:00:00Z"))).toBe(
      "2026-06-14",
    );
  });
});

describe("todayInZone", () => {
  // 2026-06-14T02:00Z is 7pm on the 13th in Los Angeles, 4am on the 14th in
  // Berlin, and 11am on the 14th in Tokyo.
  const now = new Date("2026-06-14T02:00:00Z");

  it("uses the given zone's calendar day", () => {
    expect(todayInZone("America/Los_Angeles", now)).toBe("2026-06-13");
    expect(todayInZone("Europe/Berlin", now)).toBe("2026-06-14");
    expect(todayInZone("Asia/Tokyo", now)).toBe("2026-06-14");
  });

  it("defaults to Pacific", () => {
    expect(todayInZone(undefined, now)).toBe("2026-06-13");
  });
});
