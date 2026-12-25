// @vitest-environment happy-dom
import { describe, it, expect, afterEach } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import ManageEventLayout from "~/routes/events/manage-layout";

afterEach(cleanup);

function renderLayout({ isPublic = true }: { isPublic?: boolean } = {}) {
  const Stub = createRoutesStub([
    {
      path: "/events/:eventId/manage",
      Component: ManageEventLayout,
      HydrateFallback: () => null,
      loader: () => ({ eventId: 1, title: "Test Event", isPublic }),
    },
  ]);
  render(<Stub initialEntries={["/events/1/manage"]} />);
}

describe("ManageEventLayout", () => {
  it("renders the event title and a breadcrumb trail back to the event", async () => {
    renderLayout();

    await screen.findByText("Manage: Test Event");
    const trail = within(
      screen.getByRole("navigation", { name: "Breadcrumb" }),
    );
    expect(trail.getByRole("link", { name: "Events" })).toHaveAttribute(
      "href",
      "/events",
    );
    expect(trail.getByRole("link", { name: "Test Event" })).toHaveAttribute(
      "href",
      "/events/1",
    );
    expect(trail.getByText("Manage")).toHaveAttribute("aria-current", "page");
  });

  it("renders a tab for each manage sub-page", async () => {
    renderLayout();

    await screen.findByText("Manage: Test Event");
    expect(screen.getByRole("link", { name: "Edit" })).toHaveAttribute(
      "href",
      "/events/1/manage",
    );
    expect(screen.getByRole("link", { name: "Registration" })).toHaveAttribute(
      "href",
      "/events/1/manage/registration",
    );
    expect(screen.getByRole("link", { name: "Attendees" })).toHaveAttribute(
      "href",
      "/events/1/manage/attendees",
    );
    expect(screen.getByRole("link", { name: "Publish" })).toHaveAttribute(
      "href",
      "/events/1/manage/publish",
    );
    expect(
      screen.getByRole("link", { name: "Hosts & access" }),
    ).toHaveAttribute("href", "/events/1/manage/access");
  });

  it("shows no hidden-event notice for a public event", async () => {
    renderLayout({ isPublic: true });

    await screen.findByText("Manage: Test Event");
    expect(screen.queryByText("This event is hidden.")).not.toBeInTheDocument();
  });

  it("shows a hidden-event notice linking to Publish for a hidden event", async () => {
    renderLayout({ isPublic: false });

    await screen.findByText("This event is hidden.");
    expect(
      screen.getByRole("link", { name: "Publish this event" }),
    ).toHaveAttribute("href", "/events/1/manage/publish");
  });
});
