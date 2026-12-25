// @vitest-environment happy-dom
import { describe, it, expect, afterEach } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { createRoutesStub, useLoaderData } from "react-router";
import userEvent from "@testing-library/user-event";
import HomeBanners from "~/components/home/HomeBanners";
import type { HomeBanner } from "~/lib/banners.server";

afterEach(cleanup);

const welcome: HomeBanner = {
  id: 1,
  title: "New here?",
  body: "Welcome, **friend**.",
  variant: "info",
  dismissible: true,
};
const warning: HomeBanner = {
  id: 2,
  title: null,
  body: "Beware of scams.",
  variant: "warning",
  dismissible: false,
};

// Mirrors the real home route: the loader supplies the banners and the
// dismiss action removes one, after which revalidation re-runs the loader.
function renderBanners(
  initial: HomeBanner[],
  onDismiss: () => void = () => {},
) {
  let current = initial;
  function Home() {
    return <HomeBanners banners={useLoaderData<HomeBanner[]>()} />;
  }
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: Home,
      HydrateFallback: () => null,
      loader: () => current,
    },
    {
      path: "/api/banners/:bannerId/dismiss",
      action: ({ params }) => {
        current = current.filter((b) => String(b.id) !== params.bannerId);
        onDismiss();
        return null;
      },
    },
  ]);
  return render(<Stub initialEntries={["/"]} />);
}

describe("HomeBanners", () => {
  it("renders title and markdown body", async () => {
    renderBanners([welcome]);

    expect(await screen.findByText("New here?")).toBeInTheDocument();
    expect(screen.getByText("friend").tagName).toBe("STRONG");
  });

  it("shows a dismiss button only on dismissible banners", async () => {
    renderBanners([welcome, warning]);

    await screen.findByText("Beware of scams.");
    expect(screen.getAllByRole("button", { name: "Dismiss" })).toHaveLength(1);
  });

  it("hides a banner and posts the dismissal when dismissed", async () => {
    let dismissed = false;
    renderBanners([welcome], () => {
      dismissed = true;
    });

    await userEvent.click(
      await screen.findByRole("button", { name: "Dismiss" }),
    );

    await waitFor(() =>
      expect(screen.queryByText("New here?")).not.toBeInTheDocument(),
    );
    expect(dismissed).toBe(true);
  });
});
