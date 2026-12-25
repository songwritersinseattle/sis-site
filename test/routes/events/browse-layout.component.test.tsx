// @vitest-environment happy-dom
import { describe, it, expect, afterEach, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRoutesStub } from "react-router";
import EventsBrowseLayout from "~/routes/events/browse-layout";

afterEach(cleanup);

function renderAt(path: string, isLoggedIn: boolean) {
  const Stub = createRoutesStub([
    {
      path: "/events",
      Component: EventsBrowseLayout,
      HydrateFallback: () => null,
      loader: () => ({
        isLoggedIn,
        calendarFeedUrl: null,
        categories: [
          { slug: "showcase", name: "Showcase" },
          { slug: "workshop", name: "Workshop" },
        ],
      }),
      children: [
        { index: true, Component: () => <p>Calendar view</p> },
        { path: "upcoming", Component: () => <p>List view</p> },
        { path: "past", Component: () => <p>Past view</p> },
      ],
    },
  ]);
  render(<Stub initialEntries={[path]} />);
}

describe("events/browse-layout", () => {
  it.each([
    ["/events", "Calendar view"],
    ["/events/upcoming", "List view"],
    ["/events/past", "Past view"],
  ])("frames the view at %s", async (path, viewText) => {
    renderAt(path, true);

    expect(await screen.findByText(viewText)).toBeVisible();
    expect(
      screen.getByRole("heading", { name: "Events", level: 1 }),
    ).toBeVisible();
    expect(screen.getByRole("link", { name: "Upcoming" })).toHaveAttribute(
      "href",
      "/events/upcoming",
    );
    expect(screen.getByRole("link", { name: "Past" })).toHaveAttribute(
      "href",
      "/events/past",
    );
    expect(screen.getByRole("link", { name: "Calendar" })).toHaveAttribute(
      "href",
      "/events",
    );
    expect(
      screen.getByRole("link", { name: "Request a showcase slot" }),
    ).toHaveAttribute("href", "/showcases");
  });

  it("offers no My events filter to a signed-out visitor", async () => {
    renderAt("/events?show=mine", false);

    await screen.findByText("Calendar view");
    expect(screen.queryByLabelText("Show")).toBeNull();
    expect(screen.queryByRole("button", { name: "Subscribe" })).toBeNull();
  });

  it("lets a member choose their own events, keeping the choice across views", async () => {
    const user = userEvent.setup();
    renderAt("/events?category=workshop", true);

    const show = await screen.findByLabelText("Show");
    expect(show).toHaveValue("");
    // The calendar link is on offer whichever events are showing.
    expect(
      screen.getByRole("button", { name: "Subscribe" }),
    ).toBeInTheDocument();
    await user.selectOptions(show, "My events");

    await vi.waitFor(() => expect(show).toHaveValue("mine"));
    expect(screen.getByRole("link", { name: "Upcoming" })).toHaveAttribute(
      "href",
      "/events/upcoming?category=workshop&show=mine",
    );
  });

  it("offers the category filter on every view, and keeps the choice when switching views", async () => {
    renderAt("/events/past?category=workshop&page=2", true);

    expect(await screen.findByLabelText("Category")).toHaveValue("workshop");
    expect(screen.getByRole("link", { name: "Calendar" })).toHaveAttribute(
      "href",
      "/events?category=workshop",
    );
  });

  it("also tucks the filters behind a Filter button for narrow screens", async () => {
    const user = userEvent.setup();
    renderAt("/events?show=mine", true);

    // The button says how many are in effect.
    await user.click(await screen.findByRole("button", { name: "Filter (1)" }));

    expect(
      within(screen.getByRole("dialog", { name: "Filters" })).getByLabelText(
        "Show",
      ),
    ).toHaveValue("mine");
  });
});
