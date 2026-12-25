// @vitest-environment happy-dom
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRoutesStub } from "react-router";
import { CalendarFeedSubscribe } from "~/components/events/browse/CalendarFeedSubscribe";

type Action = (args: { request: Request }) => unknown;

function renderWithFeedUrl(
  feedUrl: string | null,
  action: Action = () => null,
) {
  const Stub = createRoutesStub([
    {
      path: "/events",
      Component: () => <CalendarFeedSubscribe feedUrl={feedUrl} />,
    },
    { path: "/api/calendar-feed-token", action },
  ]);
  return render(<Stub initialEntries={["/events"]} />);
}

async function openPopover() {
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Subscribe" }));
}

describe("CalendarFeedSubscribe", () => {
  it("shows only the button until it's pressed", () => {
    renderWithFeedUrl(null);

    expect(screen.getByRole("button", { name: "Subscribe" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(
      screen.queryByRole("button", { name: "Get calendar link" }),
    ).not.toBeInTheDocument();
  });

  it("shows a generate button and no links when there is no feed token yet", async () => {
    renderWithFeedUrl(null);
    await openPopover();

    expect(
      screen.getByRole("button", { name: "Get calendar link" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /Google Calendar/ }),
    ).not.toBeInTheDocument();
  });

  it("links to Google Calendar's subscribe-by-URL endpoint with the feed URL as a webcal: cid", async () => {
    renderWithFeedUrl(
      "https://staging.example.com/my-events/abc123/calendar.ics",
    );
    await openPopover();

    const link = screen.getByRole("link", {
      name: /Subscribe on Google Calendar/,
    });
    expect(link).toHaveAttribute(
      "href",
      "https://calendar.google.com/calendar/render?cid=" +
        encodeURIComponent(
          "webcal://staging.example.com/my-events/abc123/calendar.ics",
        ),
    );
    expect(link).toHaveAttribute("target", "_blank");
  });

  it("links to a webcal: URL for Apple/Outlook, opening in the same tab", async () => {
    renderWithFeedUrl(
      "https://staging.example.com/my-events/abc123/calendar.ics",
    );
    await openPopover();

    const link = screen.getByRole("link", {
      name: "Subscribe with Apple/Outlook Calendar",
    });
    expect(link).toHaveAttribute(
      "href",
      "webcal://staging.example.com/my-events/abc123/calendar.ics",
    );
    expect(link).not.toHaveAttribute("target");
  });

  it("shows the plain feed URL for copying", async () => {
    renderWithFeedUrl(
      "https://staging.example.com/my-events/abc123/calendar.ics",
    );
    await openPopover();

    expect(
      screen.getByDisplayValue(
        "https://staging.example.com/my-events/abc123/calendar.ics",
      ),
    ).toBeInTheDocument();
  });

  describe("regenerating the link", () => {
    it("asks for confirmation instead of submitting immediately", async () => {
      const action = vi.fn<Action>(() => null);
      const user = userEvent.setup();
      renderWithFeedUrl(
        "https://staging.example.com/my-events/abc123/calendar.ics",
        action,
      );
      await openPopover();

      await user.click(screen.getByRole("button", { name: "Regenerate link" }));

      expect(
        await screen.findByRole("heading", {
          name: "Regenerate your calendar link?",
        }),
      ).toBeInTheDocument();
      expect(action).not.toHaveBeenCalled();
    });

    it("does not submit when the confirmation is cancelled", async () => {
      const action = vi.fn<Action>(() => null);
      const user = userEvent.setup();
      renderWithFeedUrl(
        "https://staging.example.com/my-events/abc123/calendar.ics",
        action,
      );
      await openPopover();
      await user.click(screen.getByRole("button", { name: "Regenerate link" }));

      await user.click(screen.getByRole("button", { name: "Cancel" }));

      expect(
        screen.queryByRole("heading", {
          name: "Regenerate your calendar link?",
        }),
      ).not.toBeInTheDocument();
      expect(action).not.toHaveBeenCalled();
    });

    it("submits regenerateCalendarFeedToken once the user confirms", async () => {
      const action = vi.fn<Action>(() => null);
      const user = userEvent.setup();
      renderWithFeedUrl(
        "https://staging.example.com/my-events/abc123/calendar.ics",
        action,
      );
      await openPopover();
      await user.click(screen.getByRole("button", { name: "Regenerate link" }));

      await user.click(screen.getByRole("button", { name: "Regenerate" }));

      expect(action).toHaveBeenCalledTimes(1);
      const request = action.mock.calls[0][0].request as Request;
      const formData = await request.formData();
      expect(formData.get("_action")).toBe("regenerateCalendarFeedToken");
    });
  });
});
