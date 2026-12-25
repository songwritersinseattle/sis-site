// @vitest-environment happy-dom
import { describe, it, expect, afterEach } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import PastEvents from "~/routes/events/past";

afterEach(cleanup);

function renderPage() {
  const Stub = createRoutesStub([
    {
      path: "/events/past",
      Component: PastEvents,
      HydrateFallback: () => null,
      loader: () => ({
        pastRows: [],
        attendeeCounts: {},
        attendeeCapacities: {},
        people: {},
        page: 1,
        pageCount: 1,
      }),
    },
  ]);
  render(<Stub initialEntries={["/events/past"]} />);
}

describe("events/past", () => {
  it("says so when there are no past events", async () => {
    renderPage();

    expect(await screen.findByText("No past events to show.")).toBeVisible();
  });
});
