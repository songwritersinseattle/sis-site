// @vitest-environment happy-dom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { OnlineDetailsSection } from "~/components/events/OnlineDetailsSection";

describe("OnlineDetailsSection", () => {
  it("renders nothing for an in-person event", () => {
    const { container } = render(
      <OnlineDetailsSection isOnline={false} details={null} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("tells viewers without access that the event is online, without a link", () => {
    render(<OnlineDetailsSection isOnline details={null} />);
    expect(screen.getByText("Online event")).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("shows the join link and instructions to viewers with access", () => {
    render(
      <OnlineDetailsSection
        isOnline
        details={{
          url: "https://zoom.us/j/123",
          instructions: "Passcode: 4567",
        }}
      />,
    );
    expect(
      screen.getByRole("link", { name: "https://zoom.us/j/123" }),
    ).toHaveAttribute("href", "https://zoom.us/j/123");
    expect(screen.getByText("Passcode: 4567")).toBeInTheDocument();
  });

  it("never renders a non-http(s) URL as a link", () => {
    render(
      <OnlineDetailsSection
        isOnline
        details={{ url: "javascript:alert(1)", instructions: null }}
      />,
    );
    expect(screen.queryByRole("link")).toBeNull();
  });
});
