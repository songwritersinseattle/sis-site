// @vitest-environment happy-dom
import { vi, describe, it, expect, afterEach, beforeEach } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRoutesStub } from "react-router";
import ShowcasesPage from "~/routes/showcases";

// ── module mocks ──────────────────────────────────────────────────────────────

vi.mock("~/lib/db", () => ({ db: {} }));
vi.mock("~/lib/form-submissions.server", () => ({}));

afterEach(cleanup);

// advanceTimers keeps user-event's internal delays working under the faked
// Date these tests install.
const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

// ── fixtures ──────────────────────────────────────────────────────────────────

// Tests pin system time to 2025-01-01; upcoming dates fall in February so they
// appear in the initial 2-month calendar view without any navigation.
const mockSeries = [
  {
    id: 1,
    name: "Couth Buzzard",
    rrule: null,
    startTime: null,
    endTime: null,
    createdAt: "2025-01-01T00:00:00",
    updatedAt: "2025-01-01T00:00:00",
    performerTierId: 1,
    upcomingDates: [
      {
        originalDate: "2025-02-03",
        date: "2025-02-03",
        isFull: false,
        isPotentiallyFull: false,
        performerCapacity: 3,
        performerTierFields: [],
      },
    ],
  },
  {
    id: 2,
    name: "Peace of Mind Brewing",
    rrule: null,
    startTime: null,
    endTime: null,
    createdAt: "2025-01-01T00:00:00",
    updatedAt: "2025-01-01T00:00:00",
    performerTierId: null,
    upcomingDates: [],
  },
];

// ── helpers ───────────────────────────────────────────────────────────────────

function renderPage({
  userId = null as string | null,
  actionResult = null as unknown,
} = {}) {
  const Stub = createRoutesStub([
    {
      path: "/showcases",
      Component: ShowcasesPage,
      HydrateFallback: () => null,
      loader: () => ({ showcaseSeriesData: mockSeries, userId }),
      action: () => actionResult,
    },
  ]);
  render(<Stub initialEntries={["/showcases"]} />);
}

async function selectDateAndContinue() {
  // February 3 is the only enabled date; DayPicker sets aria-label to the full date string
  const feb3 = await screen.findByRole("button", { name: /February 3/ });
  await user.click(feb3);
  await user.click(screen.getByRole("button", { name: "Continue" }));
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe("ShowcasesPage component", () => {
  beforeEach(() => {
    // Only fake Date so testing-library's async polling (setTimeout) still works.
    // Use the local-time constructor (not an ISO string) to avoid UTC-vs-local
    // offset pushing the date into December 2024 on UTC-offset machines.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2025, 0, 16, 12)); // Jan 16 2025, noon local
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows a disabled Continue button until a date is selected", async () => {
    renderPage();

    const continueBtn = await screen.findByRole("button", { name: "Continue" });
    expect(continueBtn).toBeDisabled();
  });

  it("enables Continue after selecting an available date", async () => {
    renderPage();

    const feb3 = await screen.findByRole("button", { name: /February 3/ });
    await user.click(feb3);

    expect(screen.getByRole("button", { name: "Continue" })).not.toBeDisabled();
  });

  // The info box used to read a series-wide column, so an applicant saw the
  // same number regardless of which date they picked.
  it("shows the selected date's max performers", async () => {
    renderPage();

    const feb3 = await screen.findByRole("button", { name: /February 3/ });
    await user.click(feb3);

    const label = await screen.findByText("Max performers:");
    expect(label.parentElement).toHaveTextContent("Max performers: 3");
  });

  it("shows a login link instead of the application form when logged out", async () => {
    renderPage({ userId: null });
    await selectDateAndContinue();

    expect(
      await screen.findByRole("link", { name: "Log in to apply" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Submit" }),
    ).not.toBeInTheDocument();
  });

  it("shows the application form when logged in", async () => {
    renderPage({ userId: "u1" });
    await selectDateAndContinue();

    expect(
      await screen.findByRole("button", { name: "Submit" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Log in to apply" }),
    ).not.toBeInTheDocument();
  });

  it("displays validation errors returned by the action", async () => {
    renderPage({
      userId: "u1",
      actionResult: {
        formState: { errorMap: { onServer: "Artist name is required" } },
      },
    });
    await selectDateAndContinue();

    await screen.findByRole("button", { name: "Submit" });
    await user.click(screen.getByRole("button", { name: "Submit" }));

    expect(
      await screen.findByText("Artist name is required"),
    ).toBeInTheDocument();
  });
});
