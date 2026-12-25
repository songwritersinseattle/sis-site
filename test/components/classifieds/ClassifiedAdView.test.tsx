// @vitest-environment happy-dom
import { createRoutesStub } from "react-router";
import { render, screen } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import {
  ClassifiedAdView,
  type ClassifiedAdViewAd,
} from "~/components/classifieds/ClassifiedAdView";

const ad: ClassifiedAdViewAd = {
  id: 12,
  title: "Wanted: bass",
  description: "Looking for a **bass**.",
  status: "open",
  categoryName: "Gear",
  createdAt: new Date("2026-03-05T20:00:00Z"),
};

function renderView(props: Partial<Parameters<typeof ClassifiedAdView>[0]>) {
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () => <ClassifiedAdView ad={ad} {...props} />,
      HydrateFallback: () => null,
    },
  ]);
  return render(<Stub initialEntries={["/"]} />);
}

describe("ClassifiedAdView", () => {
  it("shows the title, category, posted date and rendered description", async () => {
    renderView({});

    expect(
      await screen.findByRole("heading", { level: 1, name: "Wanted: bass" }),
    ).toBeTruthy();
    expect(screen.getByText(/Gear/)).toBeTruthy();
    expect(screen.getByText("Posted Mar 5, 2026")).toBeTruthy();
    expect(screen.getByText("bass", { selector: "strong" })).toBeTruthy();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("shows the ad's photos, each linking to the full-size file", async () => {
    renderView({
      images: [
        { id: 1, url: "https://b.example/uploads/1.jpg" },
        { id: 2, url: "https://b.example/uploads/2.jpg" },
      ],
    });

    const first = await screen.findByAltText("Wanted: bass (1 of 2)");
    expect(first.getAttribute("src")).toBe("https://b.example/uploads/1.jpg");
    expect(first.closest("a")?.getAttribute("href")).toBe(
      "https://b.example/uploads/1.jpg",
    );
    expect(first.closest("a")?.getAttribute("target")).toBe("_blank");
    expect(screen.getByAltText("Wanted: bass (2 of 2)")).toBeTruthy();
  });

  it("shows no photo list for an ad without photos", async () => {
    renderView({});
    await screen.findByText("Wanted: bass");
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("shows the poster and extra actions when given them", async () => {
    renderView({
      poster: { name: "Alice", image: null },
      actions: <span>Edit your ad</span>,
    });

    expect(await screen.findByText("Alice")).toBeTruthy();
    expect(screen.getByText("Edit your ad")).toBeTruthy();
  });

  it("can link the title to the ad and use a smaller heading", async () => {
    renderView({ linkTitle: true, headingLevel: 2 });

    const link = await screen.findByRole("link", { name: "Wanted: bass" });
    expect(link.getAttribute("href")).toBe("/classifieds/12");
    expect(screen.getByRole("heading", { level: 2 })).toBeTruthy();
  });

  it("explains a fulfilled or expired ad, and says nothing for an open one", async () => {
    const { unmount } = renderView({ ad: { ...ad, status: "fulfilled" } });
    expect(
      await screen.findByText("This ad has been marked fulfilled."),
    ).toBeTruthy();
    unmount();

    const expired = renderView({ ad: { ...ad, status: "expired" } });
    expect(await screen.findByText("This ad has expired.")).toBeTruthy();
    expired.unmount();

    renderView({});
    await screen.findByText("Wanted: bass");
    expect(screen.queryByText(/marked fulfilled|has expired/)).toBeNull();
  });
});
