// @vitest-environment happy-dom
import { createRoutesStub } from "react-router";
import { render, screen } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import { CardShell } from "~/components/CardShell";

function renderCard(props: Partial<React.ComponentProps<typeof CardShell>>) {
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () => <CardShell {...props}>The card text</CardShell>,
      HydrateFallback: () => null,
    },
  ]);
  return render(<Stub initialEntries={["/"]} />);
}

const imageSlot = (container: HTMLElement) =>
  container.querySelector("img")?.closest("div") ?? null;

describe("CardShell", () => {
  it("shows the image in a full-height column in the list layout", async () => {
    const { container } = renderCard({
      layout: "list",
      imageUrl: "https://b.example/a.jpg",
    });

    await screen.findByText("The card text");
    const image = container.querySelector("img");
    expect(image?.getAttribute("src")).toBe("https://b.example/a.jpg");
    expect(image?.className).toContain("self-stretch");
    expect(image?.className).toContain("w-20");
  });

  it("shows a full-width banner in the grid layout", async () => {
    const { container } = renderCard({
      layout: "grid",
      imageUrl: "https://b.example/a.jpg",
    });

    await screen.findByText("The card text");
    const image = container.querySelector("img");
    expect(image?.className).toContain("w-full");
    expect(image?.className).not.toContain("self-stretch");
  });

  it("fills the same slot with the logo placeholder when there's no image", async () => {
    for (const layout of ["list", "grid"] as const) {
      const { container, unmount } = renderCard({ layout, imageUrl: null });
      await screen.findByText("The card text");

      const slot = container.querySelector(
        'img[src*="logo-square"]',
      )?.parentElement;
      expect(slot?.className).toContain("bg-gray-200");
      expect(slot?.className).toContain(
        layout === "list" ? "self-stretch" : "w-full",
      );
      unmount();
    }
  });

  it("picks the layout from the aside when none is given", async () => {
    const withAside = renderCard({ aside: "5 going" });
    await screen.findByText("5 going");
    expect(imageSlot(withAside.container)?.className).toContain("self-stretch");
    withAside.unmount();

    // Even an empty aside selects the list layout, as event cards rely on.
    const emptyAside = renderCard({ aside: null });
    await screen.findByText("The card text");
    expect(imageSlot(emptyAside.container)?.className).toContain(
      "self-stretch",
    );
    emptyAside.unmount();

    const none = renderCard({});
    await screen.findByText("The card text");
    expect(imageSlot(none.container)?.className).toContain("w-full");
  });

  it("has no aside column in the list layout unless given one", async () => {
    const { container } = renderCard({ layout: "list" });
    await screen.findByText("The card text");
    expect(container.querySelector(".text-right")).toBeNull();
  });

  it("is a link only when given an href", async () => {
    const linked = renderCard({ href: "/events/5" });
    expect((await screen.findByRole("link")).getAttribute("href")).toBe(
      "/events/5",
    );
    linked.unmount();

    renderCard({});
    await screen.findByText("The card text");
    expect(screen.queryByRole("link")).toBeNull();
  });
});
