// @vitest-environment happy-dom
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRoutesStub } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { MessageThread } from "~/routes/messages/components/MessageThread";

vi.mock("~/lib/db", () => ({ db: {} }));

const user = userEvent.setup();

function renderThread(action: () => { error?: string; sent?: boolean }) {
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () => (
        <MessageThread
          conversation={{ messages: [] }}
          reportedMessageIds={[]}
        />
      ),
      HydrateFallback: () => null,
      action,
    },
  ]);
  render(<Stub initialEntries={["/"]} />);
}

async function send(text: string) {
  const box = await screen.findByPlaceholderText("Write a reply…");
  await user.type(box, text);
  await user.click(screen.getByRole("button", { name: "Send" }));
  return box;
}

describe("MessageThread reply form", () => {
  it("clears the box after each reply that sends", async () => {
    renderThread(() => ({ sent: true }));

    const box = await send("Hello");
    await waitFor(() => expect(box).toHaveValue(""));

    await send("Again");
    await waitFor(() => expect(box).toHaveValue(""));
  });

  it("keeps what was typed when the reply is rejected", async () => {
    renderThread(() => ({ error: "Too long" }));

    const box = await send("Hello");

    expect(await screen.findByText("⚠ Too long")).toBeInTheDocument();
    expect(box).toHaveValue("Hello");
  });
});
