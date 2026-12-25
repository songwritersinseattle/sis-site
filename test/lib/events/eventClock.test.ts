import { describe, it, expect } from "vitest";
import { hasEnded, isUpcoming } from "~/lib/events/eventClock";

const now = new Date("2026-06-14T04:00:00Z");

describe("hasEnded / isUpcoming", () => {
  it("treats an event that ended before now as ended", () => {
    const event = { endsAt: new Date("2026-06-14T03:59:59Z") };
    expect(hasEnded(event, now)).toBe(true);
    expect(isUpcoming(event, now)).toBe(false);
  });

  it("treats an event that ends exactly now as ended", () => {
    const event = { endsAt: now };
    expect(hasEnded(event, now)).toBe(true);
    expect(isUpcoming(event, now)).toBe(false);
  });

  it("treats an event that ends after now as upcoming", () => {
    const event = { endsAt: new Date("2026-06-14T04:00:01Z") };
    expect(hasEnded(event, now)).toBe(false);
    expect(isUpcoming(event, now)).toBe(true);
  });
});
