// @vitest-environment happy-dom
import { describe, it, expect, afterEach } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import HomeHero from "~/components/home/HomeHero";

afterEach(() => {
  cleanup();
});

function renderHero() {
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: HomeHero,
      HydrateFallback: () => null,
    },
  ]);
  return render(<Stub initialEntries={["/"]} />);
}

describe("HomeHero", () => {
  it("shows the 'Join us' CTA and Donate", () => {
    renderHero();

    expect(screen.getByText("Join us")).toBeInTheDocument();
    expect(screen.getByText("Donate")).toBeInTheDocument();
  });
});
