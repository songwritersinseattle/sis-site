// @vitest-environment happy-dom
import { vi, describe, it, expect, afterEach, beforeEach } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EventCalendar } from "~/components/events/EventCalendar";

afterEach(cleanup);

describe("EventCalendar", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2025, 0, 16, 12)); // Jan 16 2025, noon local
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("disables days with no entries in itemsByDate and leaves others enabled", async () => {
    const itemsByDate = new Map([["2025-01-20", ["Open Mic"]]]);

    render(
      <EventCalendar
        itemsByDate={itemsByDate}
        renderTooltip={(items) => items.map((i) => <p key={i}>{i}</p>)}
      />,
    );

    const jan20 = await screen.findByRole("button", { name: /January 20/ });
    expect(jan20).not.toBeDisabled();

    const jan21 = await screen.findByRole("button", { name: /January 21/ });
    expect(jan21).toBeDisabled();
  });

  it("calls onDaySelect when a day with entries is clicked", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const itemsByDate = new Map([["2025-01-20", ["Open Mic"]]]);
    const onDaySelect = vi.fn<(day: Date | undefined) => void>();

    render(
      <EventCalendar
        itemsByDate={itemsByDate}
        renderTooltip={(items) => items.map((i) => <p key={i}>{i}</p>)}
        onDaySelect={onDaySelect}
      />,
    );

    const jan20 = await screen.findByRole("button", { name: /January 20/ });
    await user.click(jan20);

    expect(onDaySelect.mock.calls[0][0]).toEqual(new Date(2025, 0, 20));
  });

  it("allows every day when a custom disabled function is provided", async () => {
    render(
      <EventCalendar
        itemsByDate={new Map()}
        renderTooltip={() => null}
        disabled={() => false}
      />,
    );

    const jan21 = await screen.findByRole("button", { name: /January 21/ });
    expect(jan21).not.toBeDisabled();
  });
});
