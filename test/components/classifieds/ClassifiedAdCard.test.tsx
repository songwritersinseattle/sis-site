// @vitest-environment happy-dom
import { createRoutesStub } from "react-router";
import { render, screen } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import {
  ClassifiedAdCard,
  type ClassifiedAdCardAd,
} from "~/routes/classifieds/components/ClassifiedAdCard";

const ad: ClassifiedAdCardAd = {
  id: 12,
  title: "Wanted: bass",
  excerpt: "Looking for a bass.",
  categoryName: "Gear",
  posterName: "Alice",
  posterImage: null,
  postedOn: "Mar 5, 2026",
  isOwn: false,
  thumbnailUrl: null,
};

function renderCard(overrides: Partial<ClassifiedAdCardAd> = {}) {
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () => <ClassifiedAdCard ad={{ ...ad, ...overrides }} />,
      HydrateFallback: () => null,
    },
  ]);
  return render(<Stub initialEntries={["/"]} />);
}

describe("ClassifiedAdCard", () => {
  it("shows the ad's first photo in the image slot", async () => {
    const { container } = renderCard({
      thumbnailUrl: "https://b.example/uploads/1.jpg",
    });

    await screen.findByText("Wanted: bass");
    const images = container.querySelectorAll("img");
    expect(images).toHaveLength(1);
    expect(images[0].getAttribute("src")).toBe(
      "https://b.example/uploads/1.jpg",
    );
    expect(images[0].className).toContain("self-stretch");
  });

  it("shows the logo placeholder when there's no photo, in the same slot", async () => {
    const { container } = renderCard();

    await screen.findByText("Wanted: bass");
    const placeholder = container.querySelector(
      'img[src*="logo-square"]',
    )?.parentElement;
    expect(placeholder).toBeTruthy();
    expect(placeholder?.className).toContain("self-stretch");
    expect(placeholder?.className).toContain("bg-gray-200");
  });

  it("links the title to the ad, and offers the poster an edit link", async () => {
    renderCard({ isOwn: true });

    expect(
      (await screen.findByRole("link", { name: "Wanted: bass" })).getAttribute(
        "href",
      ),
    ).toBe("/classifieds/12");
    expect(
      screen.getByRole("link", { name: "Edit your ad" }).getAttribute("href"),
    ).toBe("/classifieds/12/edit");
  });
});
