// @vitest-environment happy-dom
import { vi, describe, it, expect, afterEach } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import EditTab from "~/routes/events/manage/edit";
import { eventTimes } from "~/test/events";

vi.mock("~/lib/db", () => ({ db: {} }));

afterEach(cleanup);

const baseLoaderData = {
  event: {
    id: 1,
    seriesId: 1 as number | null,
    originalDate: "2026-08-15",
    timeZone: "America/Los_Angeles",
    ...eventTimes({ date: "2026-08-15" }),
    status: "scheduled" as "scheduled" | "cancelled" | "rescheduled",
    title: null,
    description: null,
    location: null,
    customFields: null,
    registrationOpen: true,
    commentsEnabled: true,
    isPublic: true,
  },
  effective: { title: "Test Event", imageUrl: null, categoryId: null },
  categoryFields: [],
};

function renderPage(overrides: Partial<typeof baseLoaderData> = {}) {
  const loaderData = { ...baseLoaderData, ...overrides };
  const Stub = createRoutesStub([
    {
      path: "/events/:eventId/manage",
      Component: EditTab,
      HydrateFallback: () => null,
      loader: () => loaderData,
    },
  ]);
  render(<Stub initialEntries={["/events/1/manage"]} />);
}

describe("events/manage/edit", () => {
  it("renders the event details form and a cancel button", async () => {
    renderPage();

    await screen.findByText("Event details");
    expect(screen.getByText("Cancel this event")).toBeInTheDocument();
  });

  // Visibility and Registration moved to the Publish tab (#296 follow-up).
  it("doesn't render Visibility or Registration fields", async () => {
    renderPage();

    await screen.findByText("Event details");
    expect(screen.queryByText("Visibility")).not.toBeInTheDocument();
    expect(screen.queryByText("Registration")).not.toBeInTheDocument();
  });

  it("shows an already-cancelled message instead of the cancel button", async () => {
    renderPage({
      event: { ...baseLoaderData.event, status: "cancelled" },
    });

    await screen.findByText("Event details");
    expect(
      screen.getByText("This event has already been cancelled."),
    ).toBeInTheDocument();
    expect(screen.queryByText("Cancel this event")).not.toBeInTheDocument();
  });
});
