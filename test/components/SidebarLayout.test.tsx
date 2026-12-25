// @vitest-environment happy-dom
import { describe, it, expect, afterEach } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import { SidebarLayout } from "~/components/SidebarLayout";

afterEach(cleanup);

function renderLayout() {
  const Stub = createRoutesStub([
    {
      path: "/section",
      Component: () => (
        <SidebarLayout
          title="Section"
          links={[
            { to: "/section", label: "First", end: true },
            { to: "/section/second", label: "Second" },
          ]}
        />
      ),
      HydrateFallback: () => null,
      children: [
        { index: true, Component: () => <p>First page</p> },
        { path: "second", Component: () => <p>Second page</p> },
      ],
    },
  ]);
  return render(<Stub initialEntries={["/section"]} />);
}

describe("SidebarLayout", () => {
  it("renders the title, every link, and the outlet content", async () => {
    renderLayout();

    expect(
      screen.getByRole("heading", { name: "Section" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "First" })).toHaveAttribute(
      "href",
      "/section",
    );
    expect(screen.getByRole("link", { name: "Second" })).toHaveAttribute(
      "href",
      "/section/second",
    );
    expect(await screen.findByText("First page")).toBeInTheDocument();
  });
});
