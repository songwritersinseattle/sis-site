// @vitest-environment happy-dom
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import { RequestsTable } from "~/components/SeriesAdmin/RequestsTable";
import type { RegistrationRequestDisplay } from "~/lib/events/display";

const baseRequest: RegistrationRequestDisplay = {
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

function renderTable(props: Partial<Parameters<typeof RequestsTable>[0]> = {}) {
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () => (
        <RequestsTable
          requests={[baseRequest]}
          canReview={() => true}
          {...props}
        />
      ),
      HydrateFallback: () => null,
      action: () => ({ ok: true }),
    },
  ]);
  render(<Stub initialEntries={["/"]} />);
}

describe("RequestsTable", () => {
  it("shows the Preferred Date column by default, after Submitted", async () => {
    renderTable();
    const headers = (await screen.findAllByRole("columnheader")).map(
      (h) => h.textContent,
    );
    expect(headers).toContain("Preferred Date");
    expect(headers.indexOf("Submitted")).toBeLessThan(
      headers.indexOf("Preferred Date"),
    );
  });

  it("hides the Preferred Date column when showPreferredDate is false", async () => {
    renderTable({ showPreferredDate: false });
    const headers = (await screen.findAllByRole("columnheader")).map(
      (h) => h.textContent,
    );
    expect(headers).not.toContain("Preferred Date");
    expect(headers).toContain("Submitted");
    expect(screen.queryByText("2026-03-14")).not.toBeInTheDocument();
  });
});
