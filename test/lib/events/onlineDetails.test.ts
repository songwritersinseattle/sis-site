import { describe, expect, it } from "vitest";
import { mergeSeriesAndEvent } from "~/lib/events/effectiveEventInfo";
import {
  isHttpUrl,
  omitOnlineDetails,
  onlineDetailsFromEffective,
  onlineUrlCodec,
} from "~/lib/events/onlineDetails";
import { eventTimes } from "~/test/events";

describe("isHttpUrl", () => {
  it("accepts http and https URLs", () => {
    expect(isHttpUrl("https://zoom.us/j/123")).toBe(true);
    expect(isHttpUrl("http://example.com")).toBe(true);
  });

  it("rejects other schemes and non-URLs", () => {
    expect(isHttpUrl("javascript:alert(1)")).toBe(false);
    expect(isHttpUrl("data:text/html,hi")).toBe(false);
    expect(isHttpUrl("zoom.us/j/123")).toBe(false);
  });
});

describe("onlineUrlCodec", () => {
  it("turns blank into null and trims", () => {
    expect(onlineUrlCodec.decode("")).toBeNull();
    expect(onlineUrlCodec.decode("  ")).toBeNull();
    expect(onlineUrlCodec.decode(" https://zoom.us/j/1 ")).toBe(
      "https://zoom.us/j/1",
    );
  });

  it("rejects non-http(s) URLs", () => {
    expect(() => onlineUrlCodec.decode("javascript:alert(1)")).toThrow(/http/);
  });

  it("round-trips null as an empty string", () => {
    expect(onlineUrlCodec.encode(null)).toBe("");
  });
});

describe("onlineDetailsFromEffective", () => {
  it("is null for an in-person event", () => {
    expect(
      onlineDetailsFromEffective({ onlineUrl: null, onlineInstructions: " " }),
    ).toBeNull();
  });

  it("returns whichever of url and instructions are present", () => {
    expect(
      onlineDetailsFromEffective({
        onlineUrl: null,
        onlineInstructions: "Dial 555-1234",
      }),
    ).toEqual({ url: null, instructions: "Dial 555-1234" });
  });
});

describe("omitOnlineDetails", () => {
  it("removes the fields at every depth, leaving the rest intact", () => {
    const createdAt = new Date("2026-01-01T00:00:00Z");
    const input = {
      id: 1,
      onlineUrl: "https://zoom.us/j/1",
      createdAt,
      upcomingDates: [
        { date: "2026-06-13", event: { id: 2, onlineInstructions: "pw: x" } },
      ],
    };

    expect(omitOnlineDetails(input)).toEqual({
      id: 1,
      createdAt,
      upcomingDates: [{ date: "2026-06-13", event: { id: 2 } }],
    });
  });
});

describe("mergeSeriesAndEvent", () => {
  const series = {
    id: 1,
    name: "Support Group",
    onlineUrl: "https://zoom.us/j/series",
    onlineInstructions: "Series passcode",
  } as Parameters<typeof mergeSeriesAndEvent>[0];

  it("inherits the series' join details when the event has none", () => {
    const merged = mergeSeriesAndEvent(series, {
      id: 5,
      ...eventTimes({ date: "2026-06-13" }),
      onlineUrl: null,
      onlineInstructions: "  ",
    } as Parameters<typeof mergeSeriesAndEvent>[1] & object);

    expect(merged.onlineUrl).toBe("https://zoom.us/j/series");
    expect(merged.onlineInstructions).toBe("Series passcode");
  });

  it("lets the event override the series", () => {
    const merged = mergeSeriesAndEvent(series, {
      id: 5,
      ...eventTimes({ date: "2026-06-13" }),
      onlineUrl: "https://zoom.us/j/event",
      onlineInstructions: null,
    } as Parameters<typeof mergeSeriesAndEvent>[1] & object);

    expect(merged.onlineUrl).toBe("https://zoom.us/j/event");
    expect(merged.onlineInstructions).toBe("Series passcode");
  });
});
