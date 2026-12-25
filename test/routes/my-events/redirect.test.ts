import { describe, it, expect } from "vitest";
import { loader } from "~/routes/my-events/redirect";

const target = (path: string) =>
  (
    loader({
      request: new Request(`http://localhost${path}`),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any) as Response
  ).headers.get("Location");

describe("old My Events addresses", () => {
  it.each([
    ["/my-events", "/events/upcoming?show=mine"],
    ["/my-events/past?page=2", "/events/past?page=2&show=mine"],
    [
      "/my-events/calendar?month=2025-01&category=showcase",
      "/events?month=2025-01&category=showcase&show=mine",
    ],
    ["/my-events?cancelled=1", "/events/upcoming?show=mine-cancelled"],
  ])("sends %s to %s", (from, to) => {
    expect(target(from)).toBe(to);
  });
});
