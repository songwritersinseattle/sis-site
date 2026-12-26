// @vitest-environment happy-dom
import { vi, describe, it, expect, afterEach, beforeEach } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import UpcomingEventsView from "~/routes/events/upcoming";

afterEach(cleanup);

const openMic = {
  event: {
    eventId: 1,
    date: "2025-01-20",
    title: "Open Mic Night",
    location: null,
    startTime: "19:00:00",
  },
  categoryId: 1,
  categoryName: "Open Mic",
  categoryColor: "#000000",
};

const songwriterCircle = {
  event: {
    eventId: 2,
    date: "2025-01-22",
    title: "Songwriter Circle",
    location: null,
    startTime: "18:00:00",
  },
  categoryId: 2,
  categoryName: "Circle",
  categoryColor: "#000000",
};

function renderPage(
  upcomingRows: (typeof openMic)[] = [openMic, songwriterCircle],
  standings: Record<number, "confirmed" | "waitlisted"> = {},
) {
  const Stub = createRoutesStub([
    {
      path: "/events/upcoming",
      Component: UpcomingEventsView,
      HydrateFallback: () => null,
      loader: () => ({
        upcomingRows,
        banners: {},
        attendeeCounts: {},
        attendeeCapacities: {},
        people: {},
        rosterStatuses: {},
        standings,
      }),
    },
  ]);
  return render(<Stub initialEntries={["/events/upcoming"]} />);
}

describe("UpcomingEventsView", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2025, 0, 16, 12)); // Jan 16 2025, noon local
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows all events in the List tab by default", async () => {
    renderPage();

    expect(await screen.findByText("Open Mic Night")).toBeInTheDocument();
    expect(screen.getByText("Songwriter Circle")).toBeInTheDocument();
  });

  it("says where the viewer stands on an event's card", async () => {
    renderPage([openMic, songwriterCircle], { 2: "waitlisted" });

    const card = async (title: string) =>
      (await screen.findByRole("heading", { name: title })).closest(
        "[data-card-body]",
      );
    expect(await card("Songwriter Circle")).toHaveTextContent(
      "You're on the waitlist",
    );
    expect(await card("Open Mic Night")).not.toHaveTextContent("waitlist");
  });

  it("says so when nothing is upcoming", async () => {
    renderPage([]);

    expect(
      await screen.findByText("No upcoming events at this time."),
    ).toBeVisible();
  });
});
