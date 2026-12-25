import { describe, it, expect } from "vitest";
import { loader } from "~/routes/events/calendar-redirect";

describe("events/calendar redirect", () => {
  it("sends old calendar links to /events, keeping the query string", () => {
    const response = loader({
      request: new Request(
        "http://localhost/events/calendar?month=2026-10&category=open-mic",
      ),
    } as Parameters<typeof loader>[0]);

    expect(response.status).toBe(301);
    expect(response.headers.get("Location")).toBe(
      "/events?month=2026-10&category=open-mic",
    );
  });
});
