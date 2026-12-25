// @vitest-environment happy-dom
import { describe, it, expect, afterEach } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRoutesStub } from "react-router";
import EventsCalendar from "~/routes/events/month-calendar";
import type { CalendarMonth } from "~/lib/events/publicEvents.server";

afterEach(cleanup);

const user = userEvent.setup();

function month(
  events: { eventId: number; date: string; title: string }[],
): CalendarMonth {
  return {
    events: events.map((event) => ({
      ...event,
      location: null,
      startTime: "19:00:00",
      imageUrl: null,
      categoryName: "Open Mic",
      categoryColor: "#000000",
      isOnline: false,
      cancelled: false,
    })),
    attendeeCounts: {},
    attendeeCapacities: {},
    people: {},
  };
}

const MONTHS: Record<string, CalendarMonth> = {
  "2025-01": month([
    { eventId: 1, date: "2025-01-20", title: "Open Mic Night" },
    { eventId: 2, date: "2025-01-22", title: "Songwriter Circle" },
  ]),
  "2025-03": month(
    ["First", "Second", "Third", "Fourth", "Fifth"].map((name, i) => ({
      eventId: 100 + i,
      date: "2025-03-05",
      title: `${name} Thing`,
    })),
  ),
  // Only on a neighboring month's day.
  "2025-05": month([
    { eventId: 200, date: "2025-04-30", title: "April Straggler" },
  ]),
};

/** Mirrors the real loader: the requested month. */
function renderPage(initial = "2025-01") {
  const requested: (string | null)[] = [];
  const Stub = createRoutesStub([
    {
      path: "/events",
      Component: EventsCalendar,
      HydrateFallback: () => null,
      loader: ({ request }) => {
        const shown = new URL(request.url).searchParams.get("month") ?? initial;
        requested.push(shown);
        return {
          month: shown,
          today: "2025-01-16",
          ...(MONTHS[shown] ?? month([])),
          standings: { 1: "confirmed" },
        };
      },
    },
  ]);
  render(<Stub initialEntries={["/events"]} />);
  return requested;
}

describe("events/month-calendar", () => {
  it("names each event in its day", async () => {
    renderPage();

    const grid = await screen.findByRole("table", { name: "January 2025" });
    expect(
      within(grid).getByRole("button", {
        name: /7pm Open Mic Songwriter Circle/,
      }),
    ).toBeInTheDocument();
  });

  it("says on the chip when you're going", async () => {
    renderPage();

    expect(
      await screen.findByRole("button", {
        name: /Open Mic Night.*✓ You're going!/,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Songwriter Circle/ }),
    ).not.toHaveTextContent("You're going");
  });

  it("pops open the event's card from its chip", async () => {
    renderPage();

    await user.click(
      await screen.findByRole("button", { name: /7pm.*Open Mic Night/ }),
    );

    const popover = screen.getByRole("dialog", { name: "Open Mic Night" });
    expect(within(popover).getByText("✓ You're going!")).toBeInTheDocument();
    // Details is the only way through; the card itself isn't a link here.
    const link = within(popover).getByRole("link");
    expect(link).toHaveAccessibleName("Details for Open Mic Night");
    expect(link).toHaveAttribute("href", "/events/1");

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("reverses the chip's colors while its popover is open, until closed", async () => {
    renderPage();
    const chip = await screen.findByRole("button", {
      name: /7pm.*Open Mic Night/,
    });
    expect(chip).toHaveStyle({ backgroundColor: "#000000", color: "#ffffff" });

    await user.click(chip);
    expect(chip).toHaveStyle({ backgroundColor: "#ffffff", color: "#000000" });

    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(chip).toHaveStyle({ backgroundColor: "#000000", color: "#ffffff" });
  });

  it("pops open a day's events from its day number, with no list underneath", async () => {
    renderPage();

    const dayNumber = await screen.findByRole("button", {
      name: "January 20, 1 event",
    });
    // Each event is named once, on its chip.
    expect(screen.getAllByText("Open Mic Night")).toHaveLength(1);

    await user.click(dayNumber);

    const popover = screen.getByRole("dialog", {
      name: "Events on January 20",
    });
    expect(
      within(popover).getByRole("link", {
        name: "Details for Open Mic Night",
      }),
    ).toBeInTheDocument();
  });

  it("pops open all of a day's events from its narrow-screen button", async () => {
    renderPage("2025-03");

    await user.click(
      await screen.findByRole("button", {
        name: "March 5, 5 events, show details",
      }),
    );

    const popover = screen.getByRole("dialog", { name: "Events on March 5" });
    expect(
      within(popover).getAllByRole("link", { name: /^Details for / }),
    ).toHaveLength(5);
  });

  it("marks the narrow-screen day of an event you're going to", async () => {
    renderPage();

    expect(
      await screen.findByRole("button", {
        name: /you're going, show details$/,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole("button", { name: /show details$/ }).length,
    ).toBeGreaterThan(
      screen.getAllByRole("button", { name: /you're going, show details$/ })
        .length,
    );
  });

  it("only makes days with events buttons", async () => {
    renderPage();

    await screen.findByRole("table");
    expect(
      screen.queryByRole("button", { name: /January 21/ }),
    ).not.toBeInTheDocument();
  });

  it("collapses a crowded day into '+N more', which pops open the day", async () => {
    renderPage("2025-03");

    const grid = await screen.findByRole("table");
    expect(within(grid).getAllByRole("button", { name: /7pm/ })).toHaveLength(
      3,
    );

    await user.click(screen.getByRole("button", { name: "2 more on March 5" }));

    const popover = screen.getByRole("dialog", { name: "Events on March 5" });
    expect(within(popover).getByText("Fifth Thing")).toBeInTheDocument();
  });

  it("says when a month has no events", async () => {
    renderPage("2024-06");

    expect(
      await screen.findByText("No events this month."),
    ).toBeInTheDocument();
  });

  it("shows the neighboring days' events without counting them as this month's", async () => {
    renderPage("2025-05");

    const grid = await screen.findByRole("table", { name: "May 2025" });
    expect(
      within(grid).getByRole("button", { name: /April Straggler/ }),
    ).toBeInTheDocument();
    expect(screen.getByText("No events this month.")).toBeInTheDocument();
  });

  it("pages back into the past by navigating to that month", async () => {
    const requested = renderPage();

    await user.click(
      await screen.findByRole("link", { name: "Previous month" }),
    );

    expect(
      await screen.findByRole("table", { name: "December 2024" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Open Mic Night")).not.toBeInTheDocument();
    expect(requested).toContain("2024-12");
  });
});
