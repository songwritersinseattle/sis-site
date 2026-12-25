// @vitest-environment happy-dom
import { describe, it, expect, afterEach } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import { TextLink } from "~/components/ui/TextLink";
import { TextButton } from "~/components/ui/TextButton";

afterEach(cleanup);

function renderStub(children: React.ReactNode) {
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () => <>{children}</>,
      HydrateFallback: () => null,
    },
  ]);
  return render(<Stub initialEntries={["/"]} />);
}

describe("TextLink", () => {
  it("renders a react-router Link for `to`", () => {
    renderStub(<TextLink to="/events">Events</TextLink>);
    const link = screen.getByRole("link", { name: "Events" });
    expect(link).toHaveAttribute("href", "/events");
    expect(link.className).toContain("underline hover:no-underline");
  });

  it("applies the size class and merges extra className", () => {
    renderStub(
      <TextLink to="/x" size="sm" className="text-red-600">
        X
      </TextLink>,
    );
    const link = screen.getByRole("link", { name: "X" });
    expect(link.className).toContain("text-sm");
    expect(link.className).toContain("text-red-600");
  });
});

describe("TextButton", () => {
  it("renders a type=button by default", () => {
    renderStub(<TextButton onClick={() => {}}>Remove</TextButton>);
    const button = screen.getByRole("button", { name: "Remove" });
    expect(button).toHaveAttribute("type", "button");
    expect(button.className).toContain("underline hover:no-underline");
  });

  it("applies the size class", () => {
    renderStub(<TextButton size="xs">View</TextButton>);
    expect(screen.getByRole("button", { name: "View" }).className).toContain(
      "text-xs",
    );
  });
});
