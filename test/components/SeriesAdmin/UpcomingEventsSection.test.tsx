// @vitest-environment happy-dom
import { describe, it, expect, afterEach } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRoutesStub } from "react-router";
import { UpcomingEventsSection } from "~/components/SeriesAdmin/UpcomingEventsSection";
import type { events } from "~/lib/db/schema";
import { eventTimes } from "~/test/events";

afterEach(cleanup);

const user = userEvent.setup();

function makeEvent(
  overrides: Partial<typeof events.$inferSelect>,
): typeof events.$inferSelect {
  return {
    id: 1,
    seriesId: 1,
    originalDate: "2999-01-01",
    date: "2999-01-01",
    status: "scheduled",
    isPublic: true,
    startTime: "19:00:00",
    endTime: "21:00:00",
    ...overrides,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

function renderSection(eventRows: (typeof events.$inferSelect)[]) {
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () => (
        <UpcomingEventsSection
          series={{ rrule: null, timeZone: "America/Los_Angeles" }}
          events={eventRows}
          rosterCounts={{}}
          effectiveMaxByDate={{}}
        />
      ),
      HydrateFallback: () => null,
    },
  ]);
  render(<Stub initialEntries={["/"]} />);
}

describe("UpcomingEventsSection hidden events", () => {
  it("flags a hidden upcoming event, and only that one", async () => {
    renderSection([
      makeEvent({
        id: 1,
        originalDate: "2999-01-01",
        ...eventTimes({ date: "2999-01-01" }),
      }),
      makeEvent({
        id: 2,
        originalDate: "2999-02-01",
        ...eventTimes({ date: "2999-02-01" }),
        isPublic: false,
      }),
    ]);

    const hiddenRow = (await screen.findByText("2999-02-01")).closest("tr")!;
    const publicRow = screen.getByText("2999-01-01").closest("tr")!;
    expect(within(hiddenRow).getByText(/Hidden/)).toBeInTheDocument();
    expect(within(publicRow).queryByText(/Hidden/)).not.toBeInTheDocument();
  });

  it("flags a hidden past event", async () => {
    renderSection([
      makeEvent({
        id: 3,
        originalDate: "2000-01-01",
        ...eventTimes({ date: "2000-01-01" }),
        isPublic: false,
      }),
    ]);

    await user.click(await screen.findByRole("tab", { name: /Past/ }));

    const row = (await screen.findByText("2000-01-01")).closest("tr")!;
    expect(within(row).getByText(/Hidden/)).toBeInTheDocument();
  });
});
