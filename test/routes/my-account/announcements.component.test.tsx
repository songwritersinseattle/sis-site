// @vitest-environment happy-dom
import { vi, describe, it, expect, afterEach } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import MyAccountAnnouncements from "~/routes/my-account/announcements";
import type { BannerHistoryEntry } from "~/lib/banners.server";

vi.mock("~/lib/db", () => ({ db: {} }));

afterEach(cleanup);

const entry = (overrides: Partial<BannerHistoryEntry>): BannerHistoryEntry => ({
  id: 1,
  title: null,
  body: "Body",
  variant: "info",
  postedAt: new Date("2026-06-01T12:00:00Z"),
  dismissedAt: null,
  showing: true,
  ...overrides,
});

function renderPage(announcements: BannerHistoryEntry[]) {
  const Stub = createRoutesStub([
    {
      path: "/my-account/announcements",
      Component: MyAccountAnnouncements,
      HydrateFallback: () => null,
      loader: () => ({ announcements }),
    },
  ]);
  return render(<Stub initialEntries={["/my-account/announcements"]} />);
}

describe("my-account announcements page", () => {
  it("says so when there is nothing yet", async () => {
    renderPage([]);
    expect(
      await screen.findByText("There are no announcements yet."),
    ).toBeInTheDocument();
  });

  it("renders each announcement with its title and body", async () => {
    renderPage([entry({ title: "Potluck", body: "Bring a **dish**." })]);

    expect(await screen.findByText("Potluck")).toBeInTheDocument();
    expect(screen.getByText("dish").tagName).toBe("STRONG");
  });

  it("labels what is still showing, what was dismissed, and what has ended", async () => {
    renderPage([
      entry({ id: 1, body: "Showing one", showing: true }),
      entry({
        id: 2,
        body: "Dismissed one",
        showing: false,
        dismissedAt: new Date("2026-06-05T12:00:00Z"),
      }),
      entry({ id: 3, body: "Ended one", showing: false }),
    ]);

    await screen.findByText("Showing one");
    expect(screen.getByText(/Showing on your home page/)).toBeInTheDocument();
    expect(screen.getByText(/You dismissed it on/)).toBeInTheDocument();
    expect(screen.getByText(/No longer showing/)).toBeInTheDocument();
  });
});
