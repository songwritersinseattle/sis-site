// @vitest-environment happy-dom
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { createRoutesStub, type LoaderFunctionArgs } from "react-router";
import { describe, expect, it } from "vitest";
import { ApplicationDetailDialog } from "~/components/SeriesAdmin/ApplicationDetailDialog";
import type { RegistrationRequestDisplay } from "~/lib/events/display";

const first: RegistrationRequestDisplay = {
  id: 1,
  eventId: 10,
  tierId: 1,
  userId: null,
  status: "pending",
  name: "Moon River",
  email: "moon@example.com",
  url: null,
  answers: [],
  rawAnswers: {},
  preferredDate: "2026-03-14",
  createdAt: new Date("2025-01-01T00:00:00"),
};
const second = { ...first, id: 2, eventId: 20, name: "Sun Valley" };

// Each application's series offers its own other dates.
const targetsByRequest: Record<string, string> = {
  "1": "2026-04-11",
  "2": "2026-05-09",
};

const user = userEvent.setup();

describe("ApplicationDetailDialog reassignment dates", () => {
  it("offers the dates for whichever application is showing", async () => {
    let show: (req: RegistrationRequestDisplay | null) => void = () => {};
    function Harness() {
      const [req, setReq] = useState<RegistrationRequestDisplay | null>(first);
      show = setReq;
      return (
        <ApplicationDetailDialog req={req} onOpenChange={() => {}} canReview />
      );
    }
    const Stub = createRoutesStub([
      { path: "/", Component: Harness, HydrateFallback: () => null },
      {
        path: "/api/registration-request-reassignment-targets",
        loader: ({ request }: LoaderFunctionArgs) => {
          const id = new URL(request.url).searchParams.get("requestId")!;
          return {
            targets: [
              { eventId: 99, date: targetsByRequest[id], isFull: false },
            ],
          };
        },
      },
    ]);
    render(<Stub initialEntries={["/"]} />);
    const openDates = async () =>
      user.click(
        await screen.findByRole("button", { name: "Move to a different date" }),
      );

    await openDates();
    expect(
      await screen.findByRole("option", { name: "2026-04-11" }),
    ).toBeInTheDocument();

    // As in RequestsTable: close the dialog, then open another row.
    act(() => show(null));
    act(() => show(second));
    await openDates();

    expect(
      await screen.findByRole("option", { name: "2026-05-09" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "2026-04-11" })).toBeNull();
  });
});
