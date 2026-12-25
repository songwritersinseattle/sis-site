import { afterEach, describe, it, expect, vi } from "vitest";
import {
  buildRRule,
  describeRRule,
  getUpcomingDates,
  isRRuleOccurrence,
  mergeOccurrencesWithEvents,
  mergeScheduleWithEvents,
  parseRRule,
  upcomingScheduleWithOrphans,
} from "~/lib/events/schedule";
import { instantToLocal, localToInstant } from "~/lib/events/eventTime";

// An event row's date and instants for an evening show on `date`.
function onDate(date: string) {
  const timeZone = "America/Los_Angeles";
  return {
    date,
    timeZone,
    startsAt: new Date(
      localToInstant(date, "19:00", timeZone).epochMilliseconds,
    ),
    endsAt: new Date(localToInstant(date, "21:00", timeZone).epochMilliseconds),
  };
}

// ── buildRRule / parseRRule ───────────────────────────────────────────────────

describe("buildRRule with until", () => {
  it("appends UNTIL in YYYYMMDDTHHMMSSZ format", () => {
    expect(
      buildRRule({
        freq: "monthly",
        day: "SA",
        ordinal: 2,
        interval: 1,
        until: "2026-12-31",
      }),
    ).toBe("FREQ=MONTHLY;BYDAY=2SA;UNTIL=20261231T000000Z");
  });

  it("omits UNTIL when not provided", () => {
    expect(
      buildRRule({ freq: "monthly", day: "SA", ordinal: 2, interval: 1 }),
    ).toBe("FREQ=MONTHLY;BYDAY=2SA");
  });
});

describe("parseRRule with until", () => {
  it("extracts until as YYYY-MM-DD", () => {
    const parsed = parseRRule("FREQ=MONTHLY;BYDAY=2SA;UNTIL=20261231T000000Z");
    expect(parsed?.until).toBe("2026-12-31");
  });

  it("leaves until undefined when absent", () => {
    const parsed = parseRRule("FREQ=MONTHLY;BYDAY=2SA");
    expect(parsed?.until).toBeUndefined();
  });
});

describe("getUpcomingDates with UNTIL", () => {
  it("returns no dates after the UNTIL date", () => {
    const dates = getUpcomingDates(
      "FREQ=MONTHLY;BYDAY=2SA;UNTIL=20260101T000000Z",
      12,
    );
    for (const d of dates) {
      expect(d <= "2026-01-01").toBe(true);
    }
  });
});

// ── buildRRule / parseRRule with interval ────────────────────────────────────

describe("buildRRule with interval", () => {
  it("omits INTERVAL and DTSTART when interval is 1", () => {
    expect(
      buildRRule({ freq: "monthly", day: "SA", ordinal: 2, interval: 1 }),
    ).toBe("FREQ=MONTHLY;BYDAY=2SA");
  });

  it("prepends a DTSTART and appends INTERVAL when interval > 1", () => {
    expect(
      buildRRule({
        freq: "monthly",
        day: "SA",
        ordinal: 2,
        interval: 3,
        anchorDate: "2026-06-15",
      }),
    ).toBe("DTSTART:20260615T000000Z\nRRULE:FREQ=MONTHLY;BYDAY=2SA;INTERVAL=3");
  });

  it("throws when interval > 1 and no anchorDate is given", () => {
    expect(() =>
      buildRRule({ freq: "monthly", day: "SA", ordinal: 2, interval: 3 }),
    ).toThrow("anchorDate is required when interval > 1");
  });
});

describe("parseRRule with interval", () => {
  it("defaults interval to 1 and anchorDate to undefined when absent", () => {
    const parsed = parseRRule("FREQ=MONTHLY;BYDAY=2SA");
    expect(parsed?.interval).toBe(1);
    expect(parsed?.anchorDate).toBeUndefined();
  });

  it("round-trips interval and anchorDate through buildRRule", () => {
    const rrule = buildRRule({
      freq: "monthly",
      day: "SA",
      ordinal: 2,
      interval: 3,
      anchorDate: "2026-06-15",
    });
    const parsed = parseRRule(rrule);
    expect(parsed?.interval).toBe(3);
    expect(parsed?.anchorDate).toBe("2026-06-15");
    expect(parsed?.freq).toBe("monthly");
    expect(parsed?.day).toBe("SA");
    expect(parsed?.ordinal).toBe(2);
  });
});

describe("quarterly schedules with a fixed anchor stay in phase", () => {
  const QUARTERLY_RRULE = buildRRule({
    freq: "monthly",
    day: "SA",
    ordinal: 2,
    interval: 3,
    anchorDate: "2026-06-15",
  });

  it("produces the same upcoming dates across repeated calls", () => {
    expect(getUpcomingDates(QUARTERLY_RRULE, 4)).toEqual(
      getUpcomingDates(QUARTERLY_RRULE, 4),
    );
  });

  it("spaces consecutive occurrences three months apart", () => {
    const dates = getUpcomingDates(QUARTERLY_RRULE, 4);
    expect(dates).toHaveLength(4);
    for (let i = 1; i < dates.length; i++) {
      const prevMonth =
        Number(dates[i - 1].slice(0, 4)) * 12 +
        Number(dates[i - 1].slice(5, 7));
      const thisMonth =
        Number(dates[i].slice(0, 4)) * 12 + Number(dates[i].slice(5, 7));
      expect(thisMonth - prevMonth).toBe(3);
    }
  });

  it("confirms isRRuleOccurrence agrees with getUpcomingDates for the same rule", () => {
    const dates = getUpcomingDates(QUARTERLY_RRULE, 4);
    for (const d of dates) {
      expect(isRRuleOccurrence(QUARTERLY_RRULE, d)).toBe(true);
    }
    // The month in between two quarterly occurrences should not qualify.
    const between = dates[0].slice(0, 7) === dates[1].slice(0, 7);
    expect(between).toBe(false);
  });

  it("still returns upcoming dates when the anchor is many years in the past", () => {
    // A long-running quarterly series anchored a decade ago must not have
    // its upcoming dates silently truncated to nothing.
    const longRunningRrule = buildRRule({
      freq: "monthly",
      day: "SA",
      ordinal: 2,
      interval: 3,
      anchorDate: "2016-06-15",
    });
    const dates = getUpcomingDates(longRunningRrule, 4);
    expect(dates).toHaveLength(4);
    const todayStr = new Date().toISOString().slice(0, 10);
    for (const d of dates) {
      expect(d >= todayStr).toBe(true);
      expect(isRRuleOccurrence(longRunningRrule, d)).toBe(true);
    }
  });
});

// ── describeRRule ─────────────────────────────────────────────────────────────

describe("describeRRule", () => {
  it("returns a human-readable description for a monthly byday rule", () => {
    expect(describeRRule("FREQ=MONTHLY;BYDAY=2SA")).toBe(
      "every month on 2nd Saturday",
    );
  });

  it("returns a human-readable description for a weekly rule", () => {
    expect(describeRRule("FREQ=WEEKLY;BYDAY=TU")).toBe("every week on Tuesday");
  });

  it("returns the original string when the rrule is unparseable", () => {
    expect(describeRRule("not-a-real-rrule")).toBe("not-a-real-rrule");
  });
});

// ── getUpcomingDates ──────────────────────────────────────────────────────────

describe("getUpcomingDates", () => {
  it("returns the requested number of dates", () => {
    const dates = getUpcomingDates("FREQ=MONTHLY;BYDAY=2SA", 5);
    expect(dates).toHaveLength(5);
  });

  it("returns dates in YYYY-MM-DD format", () => {
    const dates = getUpcomingDates("FREQ=MONTHLY;BYDAY=2SA", 3);
    for (const d of dates) {
      expect(d).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it("returns dates in ascending chronological order", () => {
    const dates = getUpcomingDates("FREQ=MONTHLY;BYDAY=2SA", 6);
    for (let i = 1; i < dates.length; i++) {
      expect(dates[i] > dates[i - 1]).toBe(true);
    }
  });

  it("returns only dates on or after today", () => {
    const today = new Date().toISOString().slice(0, 10);
    const dates = getUpcomingDates("FREQ=MONTHLY;BYDAY=2SA", 5);
    for (const d of dates) {
      expect(d >= today).toBe(true);
    }
  });

  it("returns an empty array for an invalid rrule", () => {
    expect(getUpcomingDates("not-valid", 5)).toEqual([]);
  });
});

// ── mergeOccurrencesWithEvents ────────────────────────────────────────────────

describe("mergeOccurrencesWithEvents", () => {
  it("keeps cancelled occurrences with their event attached (dropping is the caller's choice)", () => {
    const result = mergeOccurrencesWithEvents(
      ["2099-01-10", "2099-02-14"],
      [
        {
          originalDate: "2099-01-10",
          ...onDate("2099-01-10"),
          status: "cancelled" as const,
        },
      ],
    );
    expect(result).toHaveLength(2);
    expect(result[0].event?.status).toBe("cancelled");
    expect(result[1].event).toBeNull();
  });

  it("reports the event's date for rescheduled occurrences while keeping originalDate identity", () => {
    const result = mergeOccurrencesWithEvents(
      ["2099-01-10"],
      [
        {
          originalDate: "2099-01-10",
          ...onDate("2099-01-17"),
          status: "rescheduled" as const,
        },
      ],
    );
    expect(result[0].originalDate).toBe("2099-01-10");
    expect(result[0].date).toBe("2099-01-17");
  });
});

// ── mergeScheduleWithEvents ───────────────────────────────────────────────────

describe("mergeScheduleWithEvents", () => {
  it("returns un-overridden occurrences as scheduled with null eventId", () => {
    const result = mergeScheduleWithEvents("FREQ=MONTHLY;BYDAY=2SA", [], 3);
    expect(result).toHaveLength(3);
    for (const evt of result) {
      expect(evt.status).toBe("scheduled");
      expect(evt.eventId).toBeNull();
      expect(evt.date).toBe(evt.originalDate);
    }
  });

  it("marks an occurrence as cancelled when an override exists", () => {
    const dates = getUpcomingDates("FREQ=MONTHLY;BYDAY=2SA", 3);
    const overrides = [
      {
        id: 1,
        seriesId: 1,
        originalDate: dates[1],
        ...onDate(dates[1]),
        status: "cancelled" as const,
        createdAt: "2025-01-01T00:00:00",
        updatedAt: "2025-01-01T00:00:00",
      },
    ];

    const result = mergeScheduleWithEvents(
      "FREQ=MONTHLY;BYDAY=2SA",
      overrides,
      3,
    );

    expect(result[0].status).toBe("scheduled");
    expect(result[1].status).toBe("cancelled");
    expect(result[1].eventId).toBe(1);
    expect(result[2].status).toBe("scheduled");
  });

  it("shows the new date for a rescheduled occurrence", () => {
    const dates = getUpcomingDates("FREQ=MONTHLY;BYDAY=2SA", 3);
    const newDate = "2099-06-15";
    const overrides = [
      {
        id: 2,
        seriesId: 1,
        originalDate: dates[0],
        ...onDate(newDate),
        status: "rescheduled" as const,
        createdAt: "2025-01-01T00:00:00",
        updatedAt: "2025-01-01T00:00:00",
      },
    ];

    const result = mergeScheduleWithEvents(
      "FREQ=MONTHLY;BYDAY=2SA",
      overrides,
      3,
    );

    expect(result[0].status).toBe("rescheduled");
    expect(result[0].originalDate).toBe(dates[0]);
    expect(result[0].date).toBe(newDate);
    expect(result[0].eventId).toBe(2);
  });

  it("ignores override rows whose originalDate is not in the upcoming window", () => {
    const overrides = [
      {
        id: 3,
        seriesId: 1,
        originalDate: "2000-01-13", // far in the past
        ...onDate("2000-01-13"),
        status: "cancelled" as const,
        createdAt: "2025-01-01T00:00:00",
        updatedAt: "2025-01-01T00:00:00",
      },
    ];

    const result = mergeScheduleWithEvents(
      "FREQ=MONTHLY;BYDAY=2SA",
      overrides,
      3,
    );

    expect(result).toHaveLength(3);
    for (const evt of result) {
      expect(evt.status).toBe("scheduled");
    }
  });
});

// ── upcomingScheduleWithOrphans ──────────────────────────────────────────────

describe("upcomingScheduleWithOrphans", () => {
  it("includes a materialized event outside the rrule's own dates", () => {
    const result = upcomingScheduleWithOrphans(
      "FREQ=MONTHLY;BYDAY=2SA",
      [
        {
          id: 1,
          originalDate: "2099-03-15",
          ...onDate("2099-03-15"),
          status: "scheduled" as const,
        },
      ],
      "2099-01-01",
      2,
    );

    expect(result.some((e) => e.originalDate === "2099-03-15")).toBe(true);
  });

  it("drops a cancelled orphan and one before `today`", () => {
    const result = upcomingScheduleWithOrphans(
      "FREQ=MONTHLY;BYDAY=2SA",
      [
        {
          id: 1,
          originalDate: "2099-03-15",
          ...onDate("2099-03-15"),
          status: "cancelled" as const,
        },
        {
          id: 2,
          originalDate: "2000-01-01",
          ...onDate("2000-01-01"),
          status: "scheduled" as const,
        },
      ],
      "2099-01-01",
      2,
    );

    expect(result.some((e) => e.originalDate === "2099-03-15")).toBe(false);
    expect(result.some((e) => e.originalDate === "2000-01-01")).toBe(false);
  });

  it("falls back to every future materialized event when there's no rrule", () => {
    const result = upcomingScheduleWithOrphans(
      null,
      [
        {
          id: 1,
          originalDate: "2099-03-15",
          ...onDate("2099-03-15"),
          status: "scheduled" as const,
        },
        {
          id: 2,
          originalDate: "2099-04-15",
          ...onDate("2099-04-15"),
          status: "scheduled" as const,
        },
      ],
      "2099-01-01",
    );

    expect(result.map((e) => e.originalDate)).toEqual([
      "2099-03-15",
      "2099-04-15",
    ]);
  });

  it("sorts merged rrule dates and orphans together", () => {
    const [first, second] = getUpcomingDates("FREQ=MONTHLY;BYDAY=2SA", 2);
    const result = upcomingScheduleWithOrphans(
      "FREQ=MONTHLY;BYDAY=2SA",
      [
        {
          id: 1,
          originalDate: "2099-01-01",
          ...onDate("2099-01-01"),
          status: "scheduled" as const,
        },
      ],
      "1999-01-01",
      2,
    );

    const dates = result.map((e) => e.originalDate);
    expect(dates).toContain(first);
    expect(dates).toContain(second);
    expect(dates).toContain("2099-01-01");
    expect(dates).toEqual([...dates].sort((a, b) => a.localeCompare(b)));
  });
});

describe("getUpcomingDates in the Pacific evening", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("still includes today's occurrence after UTC has rolled over to tomorrow", () => {
    // 7pm PDT on Saturday 2026-06-13 is already 02:00 UTC on Sunday the 14th.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-06-14T02:00:00Z"));

    expect(getUpcomingDates("FREQ=WEEKLY;BYDAY=SA", 2)).toEqual([
      "2026-06-13",
      "2026-06-20",
    ]);
  });
});

// ── time zones ────────────────────────────────────────────────────────────────

describe("getUpcomingDates in the series' time zone", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  // 02:00 UTC on 2026-06-14 is Saturday evening (7pm) in Los Angeles but
  // already Sunday in Tokyo (11am).
  const now = new Date("2026-06-14T02:00:00Z");

  it("starts from today's date in the given zone", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(now);

    expect(
      getUpcomingDates("FREQ=WEEKLY;BYDAY=SA", 2, "America/Los_Angeles"),
    ).toEqual(["2026-06-13", "2026-06-20"]);
    // Calling again for a different zone must not reuse the first answer.
    expect(getUpcomingDates("FREQ=WEEKLY;BYDAY=SA", 2, "Asia/Tokyo")).toEqual([
      "2026-06-20",
      "2026-06-27",
    ]);
  });

  it("defaults to Pacific", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(now);

    expect(getUpcomingDates("FREQ=WEEKLY;BYDAY=SA", 1)).toEqual(["2026-06-13"]);
  });

  it("keeps the UNTIL day inclusive in every zone", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-06-14T12:00:00Z"));

    for (const zone of [
      "America/Los_Angeles",
      "America/New_York",
      "UTC",
      "Europe/Berlin",
      "Asia/Tokyo",
      "Pacific/Auckland",
    ]) {
      expect(
        getUpcomingDates(
          "FREQ=WEEKLY;BYDAY=SA;UNTIL=20260627T000000Z",
          10,
          zone,
        ),
      ).toEqual(["2026-06-20", "2026-06-27"]);
    }
  });

  it("includes an UNTIL day that is also today", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-06-13T20:00:00Z")); // Saturday afternoon, Pacific

    expect(
      getUpcomingDates(
        "FREQ=WEEKLY;BYDAY=SA;UNTIL=20260613T000000Z",
        3,
        "America/Los_Angeles",
      ),
    ).toEqual(["2026-06-13"]);
  });
});

describe("a recurring event keeps its local start time across DST", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("is 7pm local on every second Saturday, though the UTC instant shifts", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-01-01T12:00:00Z"));

    const dates = getUpcomingDates("FREQ=MONTHLY;BYDAY=2SA", 12);
    expect(dates).toHaveLength(12);

    const utcHours = new Set<string>();
    for (const date of dates) {
      const instant = localToInstant(date, "19:00");
      expect(instantToLocal(instant)).toEqual({ date, time: "19:00" });
      utcHours.add(instant.toString().slice(11, 13));
    }
    // 03:00Z in winter (PST), 02:00Z in summer (PDT): the instant moved, the
    // local time didn't.
    expect(utcHours).toEqual(new Set(["02", "03"]));
  });
});
