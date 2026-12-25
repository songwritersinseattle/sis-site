// @vitest-environment happy-dom
import { describe, it, expect, afterEach } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import EventCategoryBadge from "~/components/events/EventCategoryBadge";

afterEach(cleanup);

describe("EventCategoryBadge", () => {
  it("uses white text on a dark category color", () => {
    render(
      <EventCategoryBadge categoryName="Open Mic" categoryColor="#c43d00" />,
    );

    expect(screen.getByText("Open Mic")).toHaveStyle({
      backgroundColor: "#c43d00",
      color: "#ffffff",
    });
  });

  it("uses black text on a light category color", () => {
    render(
      <EventCategoryBadge categoryName="Bright" categoryColor="#f5f542" />,
    );

    expect(screen.getByText("Bright")).toHaveStyle({
      backgroundColor: "#f5f542",
      color: "#000000",
    });
  });

  it("falls back to gray with white text when no color is set", () => {
    render(<EventCategoryBadge categoryName="Uncategorized" />);

    expect(screen.getByText("Uncategorized")).toHaveStyle({
      backgroundColor: "#6b7280",
      color: "#ffffff",
    });
  });
});
