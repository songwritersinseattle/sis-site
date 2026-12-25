// @vitest-environment happy-dom
import { describe, it, expect, afterEach } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import AdminLayout from "~/routes/admin";

afterEach(cleanup);

function renderSidebar(permissions: {
  canManageUsers: boolean;
  canManageAllSeries: boolean;
  canManageBanners: boolean;
  canManageClassifiedCategories: boolean;
  canManageEventCategories: boolean;
  canManageCoupons: boolean;
}) {
  const Stub = createRoutesStub([
    {
      path: "/admin",
      Component: AdminLayout,
      HydrateFallback: () => null,
      loader: () => permissions,
    },
  ]);
  render(<Stub initialEntries={["/admin"]} />);
}

async function sidebarLabels() {
  const nav = (await screen.findByRole("navigation")) as HTMLElement;
  return [...nav.querySelectorAll("a")].map((link) => link.textContent);
}

describe("admin sidebar", () => {
  it("lists every section A to Z", async () => {
    renderSidebar({
      canManageUsers: true,
      canManageAllSeries: true,
      canManageBanners: true,
      canManageClassifiedCategories: true,
      canManageEventCategories: true,
      canManageCoupons: true,
    });

    expect(await sidebarLabels()).toEqual([
      "Banners",
      "Classified Categories",
      "Classified Reports",
      "Comments",
      "Coupons",
      "Event Categories",
      "Event Series",
      "Events",
      "Message Reports",
      "Users",
    ]);
  });

  it("keeps the order when some sections are hidden", async () => {
    renderSidebar({
      canManageUsers: true,
      canManageAllSeries: true,
      canManageBanners: false,
      canManageClassifiedCategories: false,
      canManageEventCategories: false,
      canManageCoupons: false,
    });

    expect(await sidebarLabels()).toEqual([
      "Classified Reports",
      "Comments",
      "Event Series",
      "Events",
      "Message Reports",
      "Users",
    ]);
  });

  it("shows a banner admin only the Banners section", async () => {
    renderSidebar({
      canManageUsers: false,
      canManageAllSeries: false,
      canManageBanners: true,
      canManageClassifiedCategories: false,
      canManageEventCategories: false,
      canManageCoupons: false,
    });

    expect(await sidebarLabels()).toEqual(["Banners"]);
  });
});
