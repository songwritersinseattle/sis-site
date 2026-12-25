import { describe, it, expect } from "vitest";
import {
  eventInstants,
  eventLocalSchedule,
  instantToLocal,
  localToInstant,
} from "~/lib/events/eventTime";
import { getEventUtcTimeRange } from "~/lib/events/addToCalendar";

describe("localToInstant", () => {
  it("resolves a summer time with the PDT offset", () => {
    expect(localToInstant("2026-07-04", "19:00").toString()).toBe(
      "2026-07-05T02:00:00Z",
    );
  });

  it("resolves a winter time with the PST offset", () => {
    expect(localToInstant("2026-01-10", "19:00").toString()).toBe(
      "2026-01-11T03:00:00Z",
    );
  });

  it("accepts HH:MM:SS as well as HH:MM", () => {
    expect(localToInstant("2026-07-04", "19:00:00").toString()).toBe(
      localToInstant("2026-07-04", "19:00").toString(),
    );
  });

  it("uses the given zone", () => {
    expect(
      localToInstant("2026-07-04", "19:00", "America/New_York").toString(),
    ).toBe("2026-07-04T23:00:00Z");
    expect(localToInstant("2026-07-04", "19:00", "Asia/Tokyo").toString()).toBe(
      "2026-07-04T10:00:00Z",
    );
  });

  // These two match what Postgres's AT TIME ZONE produced when migration
  // 0010 backfilled events.starts_at, so the app and the database agree.
  it("moves a time in the skipped spring hour forward by the gap", () => {
    expect(localToInstant("2026-03-08", "02:30").toString()).toBe(
      "2026-03-08T10:30:00Z", // 03:30 PDT
    );
  });

  it("resolves a time in the repeated autumn hour to standard time", () => {
    expect(localToInstant("2026-11-01", "01:30").toString()).toBe(
      "2026-11-01T09:30:00Z", // 01:30 PST, the second 01:30
    );
  });
});

describe("eventInstants", () => {
  it("returns the start and end on the same day", () => {
    const { start, end } = eventInstants("2026-07-04", "19:00", "21:00");
    expect(start.toString()).toBe("2026-07-05T02:00:00Z");
    expect(end.toString()).toBe("2026-07-05T04:00:00Z");
  });

  it("ends on the next day when the end time is before the start time", () => {
    const { start, end } = eventInstants("2026-07-06", "22:00", "01:00");
    expect(start.toString()).toBe("2026-07-07T05:00:00Z");
    expect(end.toString()).toBe("2026-07-07T08:00:00Z");
  });

  it("measures the real duration across a DST change", () => {
    // 22:00 Sat to 04:00 Sun on the spring-forward night is five hours long.
    const { start, end } = eventInstants("2026-03-07", "22:00", "04:00");
    expect(end.epochMilliseconds - start.epochMilliseconds).toBe(
      5 * 60 * 60 * 1000,
    );
  });
});

describe("instantToLocal", () => {
  it("gives the local date and time in the zone", () => {
    const instant = new Date("2026-07-05T02:00:00Z");
    expect(instantToLocal(instant)).toEqual({
      date: "2026-07-04",
      time: "19:00",
    });
    expect(instantToLocal(instant, "Asia/Tokyo")).toEqual({
      date: "2026-07-05",
      time: "11:00",
    });
  });

  it("round-trips with localToInstant", () => {
    for (const [date, time] of [
      ["2026-07-04", "19:00"],
      ["2026-01-10", "00:00"],
      ["2026-11-01", "01:30"],
      ["2026-12-31", "23:59"],
    ]) {
      expect(instantToLocal(localToInstant(date, time))).toEqual({
        date,
        time,
      });
    }
  });
});

describe("getEventUtcTimeRange", () => {
  const instantsFor = (
    date: string,
    startTime: string,
    endTime: string,
    timeZone?: string,
  ) => {
    const { start, end } = eventInstants(date, startTime, endTime, timeZone);
    return {
      startsAt: new Date(start.epochMilliseconds),
      endsAt: new Date(end.epochMilliseconds),
    };
  };

  it("returns the stored instants as UTC zoned date-times", () => {
    const { start, end } = getEventUtcTimeRange(
      instantsFor("2026-07-04", "19:00", "21:00"),
    );
    expect(start.toString()).toBe("2026-07-05T02:00:00+00:00[UTC]");
    expect(end.toString()).toBe("2026-07-05T04:00:00+00:00[UTC]");
  });

  it("ends an overnight event on the next day", () => {
    const { end } = getEventUtcTimeRange(
      instantsFor("2026-07-06", "22:00", "01:00"),
    );
    expect(end.toString()).toBe("2026-07-07T08:00:00+00:00[UTC]");
  });

  it("honors the event's own zone, not Pacific", () => {
    const { start } = getEventUtcTimeRange(
      instantsFor("2026-07-04", "19:00", "21:00", "Asia/Tokyo"),
    );
    expect(start.toString()).toBe("2026-07-04T10:00:00+00:00[UTC]");
  });
});

describe("eventLocalSchedule", () => {
  it("reads the date and times on the wall in the event's own zone", () => {
    // 7-9pm in Tokyo is the morning of the same day in UTC; the Pacific
    // reading would be the previous day.
    const schedule = eventLocalSchedule({
      timeZone: "Asia/Tokyo",
      startsAt: new Date("2026-07-04T10:00:00Z"),
      endsAt: new Date("2026-07-04T12:00:00Z"),
    });
    expect(schedule).toEqual({
      date: "2026-07-04",
      startTime: "19:00",
      endTime: "21:00",
    });
  });

  it("keeps an overnight event on its start date", () => {
    const { start, end } = eventInstants("2026-07-06", "22:00", "01:00");
    expect(
      eventLocalSchedule({
        timeZone: "America/Los_Angeles",
        startsAt: new Date(start.epochMilliseconds),
        endsAt: new Date(end.epochMilliseconds),
      }),
    ).toEqual({ date: "2026-07-06", startTime: "22:00", endTime: "01:00" });
  });
});
