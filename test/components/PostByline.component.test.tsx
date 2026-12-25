// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import PostByline from "~/components/PostByline";

afterEach(cleanup);

function renderByline(props: Parameters<typeof PostByline>[0]) {
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () => <PostByline {...props} />,
      HydrateFallback: () => null,
    },
  ]);
  return render(<Stub initialEntries={["/"]} />);
}

describe("PostByline", () => {
  it("shows the date as written, whatever zone the viewer is in", () => {
    renderByline({
      publishedAt: new Date("2013-08-25T00:00:00Z"),
      authorName: null,
      authorLogin: null,
    });

    expect(screen.getByText("August 25, 2013")).toBeInTheDocument();
  });

  it("links the author to their archive when there is one", () => {
    renderByline({
      publishedAt: new Date("2013-08-25T00:00:00Z"),
      authorName: "Char Seawell",
      authorLogin: "charseawell",
    });

    expect(screen.getByRole("link", { name: "Char Seawell" })).toHaveAttribute(
      "href",
      "/author/charseawell",
    );
  });

  it("names an author who has no archive without a link", () => {
    renderByline({
      publishedAt: new Date("2013-08-25T00:00:00Z"),
      authorName: "A Guest",
      authorLogin: null,
    });

    expect(screen.getByText(/by A Guest/)).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
});
