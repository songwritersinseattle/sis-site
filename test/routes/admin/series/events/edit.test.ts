import { describe, it, expect, vi } from "vitest";

vi.mock("react-router", () => ({
  redirect: (url: string, status: number) =>
    new Response(null, { status, headers: { Location: url } }),
}));

import { loader } from "~/routes/admin/series/events/edit";

describe("admin series event edit redirect", () => {
  it("redirects to the event's real management page (#290)", () => {
    const result = loader({
      params: { seriesId: "1", eventId: "42" },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    expect(result).toBeInstanceOf(Response);
    expect((result as Response).status).toBe(301);
    expect((result as Response).headers.get("Location")).toBe(
      "/events/42/manage",
    );
  });
});
