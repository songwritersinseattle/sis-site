// @vitest-environment happy-dom
import { describe, it, expect, afterEach } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import { Breadcrumbs } from "~/components/ui/Breadcrumbs";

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

describe("Breadcrumbs", () => {
  it("is a labelled navigation landmark holding an ordered list of the trail", () => {
    renderStub(
      <Breadcrumbs
        items={[
          { label: "Classifieds", to: "/classifieds" },
          { label: "Guitar for sale", to: "/classifieds/4" },
          { label: "Edit" },
        ]}
      />,
    );

    const nav = screen.getByRole("navigation", { name: "Breadcrumb" });
    const items = within(nav).getAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual([
      "Classifieds›",
      "Guitar for sale›",
      "Edit",
    ]);
  });

  it("links every crumb but the last, which is the current page", () => {
    renderStub(
      <Breadcrumbs
        items={[
          { label: "Classifieds", to: "/classifieds" },
          { label: "Guitar for sale", to: "/classifieds/4" },
          { label: "Edit" },
        ]}
      />,
    );

    expect(screen.getByRole("link", { name: "Classifieds" })).toHaveAttribute(
      "href",
      "/classifieds",
    );
    expect(
      screen.getByRole("link", { name: "Guitar for sale" }),
    ).toHaveAttribute("href", "/classifieds/4");
    expect(screen.queryByRole("link", { name: "Edit" })).toBeNull();
    expect(screen.getByText("Edit")).toHaveAttribute("aria-current", "page");
  });

  it("never links the last crumb, even if it has a destination", () => {
    renderStub(
      <Breadcrumbs
        items={[
          { label: "Classifieds", to: "/classifieds" },
          { label: "Guitar for sale", to: "/classifieds/4" },
        ]}
      />,
    );

    expect(screen.queryByRole("link", { name: "Guitar for sale" })).toBeNull();
    expect(screen.getByText("Guitar for sale")).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("shows an earlier crumb without a destination as plain text", () => {
    renderStub(
      <Breadcrumbs
        items={[{ label: "Classifieds" }, { label: "Post an ad" }]}
      />,
    );

    expect(screen.queryAllByRole("link")).toEqual([]);
    expect(screen.getByText("Classifieds")).not.toHaveAttribute("aria-current");
  });

  it("hides the separators from assistive technology", () => {
    renderStub(
      <Breadcrumbs
        items={[
          { label: "Classifieds", to: "/classifieds" },
          { label: "Post" },
        ]}
      />,
    );

    expect(screen.getByText("›")).toHaveAttribute("aria-hidden", "true");
  });
});
