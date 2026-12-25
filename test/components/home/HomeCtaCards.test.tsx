// @vitest-environment happy-dom
import { describe, it, expect, afterEach } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import HomeCtaCards from "~/components/home/HomeCtaCards";

afterEach(() => {
  cleanup();
});

function renderCards(loggedIn: boolean) {
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () => <HomeCtaCards loggedIn={loggedIn} />,
      HydrateFallback: () => null,
    },
  ]);
  return render(<Stub initialEntries={["/"]} />);
}

describe("HomeCtaCards", () => {
  it("shows the 'Join for free' card for a logged-out visitor", () => {
    renderCards(false);

    expect(screen.getByText("Join for free")).toBeInTheDocument();
  });

  it("hides the 'Join for free' card for a logged-in visitor, keeping the others", () => {
    renderCards(true);

    expect(screen.queryByText("Join for free")).not.toBeInTheDocument();
    expect(screen.getByText("Perform at a showcase")).toBeInTheDocument();
    expect(screen.getByText("Volunteer with us")).toBeInTheDocument();
  });
});
