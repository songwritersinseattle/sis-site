import { describe, expect, it } from "vitest";
import {
  parsePostDateInput,
  postDateInputValue,
  todayAsPostDate,
} from "~/lib/postDate";

describe("parsePostDateInput", () => {
  it("reads a day as midnight UTC", () => {
    expect(parsePostDateInput("2013-08-25")).toEqual(
      new Date("2013-08-25T00:00:00Z"),
    );
  });

  it.each(["", "2013-8-25", "08/25/2013", "2013-02-31", "2013-13-01", "soon"])(
    "refuses %j",
    (value) => {
      expect(parsePostDateInput(value)).toBeNull();
    },
  );
});

describe("postDateInputValue", () => {
  it("writes the day a post shows, which parsing reads back", () => {
    const date = new Date("2013-08-25T00:00:00Z");
    expect(postDateInputValue(date)).toBe("2013-08-25");
    expect(parsePostDateInput(postDateInputValue(date))).toEqual(date);
  });
});

describe("todayAsPostDate", () => {
  it("is the day in Seattle, not in UTC", () => {
    // 9pm on 14 March in Seattle (PDT) is already 15 March in UTC.
    expect(todayAsPostDate(new Date("2026-03-15T04:00:00Z"))).toEqual(
      new Date("2026-03-14T00:00:00Z"),
    );
    // Noon in Seattle is the same day in UTC.
    expect(todayAsPostDate(new Date("2026-03-14T19:00:00Z"))).toEqual(
      new Date("2026-03-14T00:00:00Z"),
    );
  });
});
