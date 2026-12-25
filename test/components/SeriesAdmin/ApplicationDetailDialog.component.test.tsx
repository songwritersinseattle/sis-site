// @vitest-environment happy-dom
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { createRoutesStub } from "react-router";
import { describe, expect, it, vi } from "vitest";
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
const second = { ...first, id: 2, name: "Sun Valley" };

const user = userEvent.setup();

function renderDialog(action: () => { ok?: boolean; error?: string }) {
  const onOpenChange = vi.fn<(open: boolean) => void>();
  function Harness() {
    const [req, setReq] = useState(first);
    return (
      <>
        {/* Outside the modal's reach for a real user, so clicked directly. */}
        <button data-testid="switch" onClick={() => setReq(second)}>
          Switch
        </button>
        <ApplicationDetailDialog
          req={req}
          onOpenChange={onOpenChange}
          canReview
        />
      </>
    );
  }
  const Stub = createRoutesStub([
    { path: "/", Component: Harness, HydrateFallback: () => null, action },
  ]);
  render(<Stub initialEntries={["/"]} />);
  return { onOpenChange };
}

async function approve() {
  const button = await screen.findByRole("button", { name: "Approve" });
  await waitFor(() => expect(button).toBeEnabled());
  await user.click(button);
}

describe("ApplicationDetailDialog", () => {
  it("shows the action's error, again after a retry", async () => {
    const { onOpenChange } = renderDialog(() => ({ error: "Tier is full" }));

    await approve();
    expect(await screen.findByText("Tier is full")).toBeInTheDocument();

    await approve();
    expect(await screen.findByText("Tier is full")).toBeInTheDocument();
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("drops the error when it switches to another request", async () => {
    renderDialog(() => ({ error: "Tier is full" }));
    await approve();
    await screen.findByText("Tier is full");

    screen.getByTestId("switch").click();

    expect(await screen.findByText("Sun Valley")).toBeInTheDocument();
    expect(screen.queryByText("Tier is full")).not.toBeInTheDocument();
  });

  it("closes once the action succeeds", async () => {
    const { onOpenChange } = renderDialog(() => ({ ok: true }));

    await approve();

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(onOpenChange).toHaveBeenCalledTimes(1);
  });
});
