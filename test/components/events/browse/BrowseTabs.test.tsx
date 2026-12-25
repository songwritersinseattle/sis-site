// @vitest-environment happy-dom
import { describe, it, expect, afterEach } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import { BrowseTabs } from "~/components/events/browse/BrowseTabs";

afterEach(cleanup);

function renderAt(path: string, carry: string[]) {
  const Stub = createRoutesStub([
    {
      path: "/my-events/*",
      Component: () => <BrowseTabs basePath="/my-events" carry={carry} />,
      HydrateFallback: () => null,
    },
  ]);
  render(<Stub initialEntries={[path]} />);
}

describe("BrowseTabs", () => {
  it("links the three views under the base path", async () => {
    renderAt("/my-events", []);

    expect(
      await screen.findByRole("link", { name: "Upcoming" }),
    ).toHaveAttribute("href", "/my-events");
    expect(screen.getByRole("link", { name: "Past" })).toHaveAttribute(
      "href",
      "/my-events/past",
    );
    expect(screen.getByRole("link", { name: "Calendar" })).toHaveAttribute(
      "href",
      "/my-events/calendar",
    );
  });

  it("carries only the named params across views, leaving a page or month behind", async () => {
    renderAt(
      "/my-events/past?category=showcase&cancelled=1&page=2&month=2025-01",
      ["category", "cancelled"],
    );

    expect(
      await screen.findByRole("link", { name: "Calendar" }),
    ).toHaveAttribute(
      "href",
      "/my-events/calendar?category=showcase&cancelled=1",
    );
  });

  it("marks the current view", async () => {
    renderAt("/my-events/past", []);

    expect(await screen.findByRole("link", { name: "Past" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("link", { name: "Upcoming" })).not.toHaveAttribute(
      "aria-current",
    );
  });
});
