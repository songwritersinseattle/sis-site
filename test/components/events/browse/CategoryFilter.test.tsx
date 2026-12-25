// @vitest-environment happy-dom
import { describe, it, expect, afterEach } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRoutesStub } from "react-router";
import { CategoryFilter } from "~/components/events/browse/CategoryFilter";

afterEach(cleanup);

const CATEGORIES = [
  { slug: "showcase", name: "Showcase" },
  { slug: "workshop", name: "Workshop" },
];

function renderAt(
  path: string,
  categories = CATEGORIES,
): { requestedUrls: string[] } {
  const requestedUrls: string[] = [];
  const Stub = createRoutesStub([
    {
      path: "/events/calendar",
      Component: () => <CategoryFilter categories={categories} />,
      HydrateFallback: () => null,
      loader: ({ request }) => {
        requestedUrls.push(request.url);
        return null;
      },
    },
  ]);
  render(<Stub initialEntries={[path]} />);
  return { requestedUrls };
}

describe("CategoryFilter", () => {
  it("offers All categories plus each category", async () => {
    renderAt("/events/calendar");

    const select = await screen.findByLabelText("Category");
    expect(select).toHaveValue("");
    expect(
      screen.getAllByRole("option").map((option) => option.textContent),
    ).toEqual(["All categories", "Showcase", "Workshop"]);
  });

  it("reflects the category in the URL, and ignores an unknown one", async () => {
    renderAt("/events/calendar?category=workshop");
    expect(await screen.findByLabelText("Category")).toHaveValue("workshop");

    cleanup();
    renderAt("/events/calendar?category=nope");
    expect(await screen.findByLabelText("Category")).toHaveValue("");
  });

  it("filters as soon as a category is chosen, keeping other params but starting again from page 1", async () => {
    const user = userEvent.setup();
    const { requestedUrls } = renderAt(
      "/events/calendar?month=2025-01&cancelled=1&page=3",
    );

    await user.selectOptions(
      await screen.findByLabelText("Category"),
      "Showcase",
    );

    await screen.findByLabelText("Category");
    const last = new URL(requestedUrls.at(-1)!);
    expect(last.pathname).toBe("/events/calendar");
    expect(last.searchParams.get("category")).toBe("showcase");
    expect(last.searchParams.get("month")).toBe("2025-01");
    expect(last.searchParams.get("cancelled")).toBe("1");
    expect(last.searchParams.has("page")).toBe(false);
  });

  it("hides itself when there's nothing to choose between", async () => {
    renderAt("/events/calendar", [{ slug: "workshop", name: "Workshop" }]);

    // Let the stub render, then check nothing was drawn.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByLabelText("Category")).toBeNull();
  });
});
