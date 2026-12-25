// @vitest-environment happy-dom
import { describe, it, expect, afterEach } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import { Button, ButtonLink } from "~/components/ui/Button";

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

describe("ButtonLink", () => {
  it("is a link, not a button, that goes to its destination", () => {
    renderStub(<ButtonLink to="/classifieds/new">Post an ad</ButtonLink>);

    expect(screen.getByRole("link", { name: "Post an ad" })).toHaveAttribute(
      "href",
      "/classifieds/new",
    );
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("looks the same as a Button of the same size and variant", () => {
    renderStub(
      <>
        <Button size="sm" variant="outline">
          A
        </Button>
        <ButtonLink to="/x" size="sm" variant="outline">
          B
        </ButtonLink>
      </>,
    );

    const look = (el: HTMLElement) =>
      el.className
        .split(" ")
        .filter((c) =>
          /^(bg-|border|rounded|px-|py-|text-sm|hover:bg|hover:text)/.test(c),
        )
        .sort();
    expect(look(screen.getByRole("link"))).toEqual(
      look(screen.getByRole("button")),
    );
  });

  it("merges a caller's className", () => {
    renderStub(
      <ButtonLink to="/x" className="mt-4">
        Go
      </ButtonLink>,
    );

    expect(screen.getByRole("link").className).toContain("mt-4");
  });
});
