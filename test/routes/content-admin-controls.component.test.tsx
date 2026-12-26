// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppAbilityProvider } from "~/components/auth/AppAbility";
import {
  clearCachedCurrentUser,
  refreshCachedCurrentUser,
} from "~/lib/client-user-api";
import Page from "~/routes/page";

afterEach(() => {
  cleanup();
  clearCachedCurrentUser();
  vi.unstubAllGlobals();
});

async function renderPageAs(
  abilityRules: { action: string; subject: string }[],
) {
  vi.stubGlobal("fetch", async () =>
    Response.json({
      user: {
        id: "u1",
        name: "Alice",
        email: "alice@example.com",
        image: null,
        bio: null,
        roles: [],
        abilityRules,
        accountSetupCompletedAt: null,
      },
    }),
  );
  await refreshCachedCurrentUser();

  const page = {
    id: 7,
    slug: "about",
    title: "About",
    html: "<p>Hello</p>",
    headings: [],
    showTableOfContents: false,
  };
  const Stub = createRoutesStub([
    {
      path: "/about",
      Component: () => (
        <AppAbilityProvider>
          {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
          <Page {...({ loaderData: { page } } as any)} />
        </AppAbilityProvider>
      ),
    },
  ]);
  render(<Stub initialEntries={["/about"]} />);
  await screen.findByText("Hello");
}

describe("admin controls on a page", () => {
  it("links someone who manages pages to edit it and see its history", async () => {
    await renderPageAs([{ action: "manage", subject: "Page" }]);

    expect(await screen.findByRole("link", { name: "Edit" })).toHaveAttribute(
      "href",
      "/admin/cms/pages/7",
    );
    expect(screen.getByRole("link", { name: "History" })).toHaveAttribute(
      "href",
      "/admin/cms/pages/7/history",
    );
  });

  it("shows nothing to anyone else", async () => {
    await renderPageAs([]);

    expect(screen.queryByRole("link", { name: "Edit" })).toBeNull();
  });
});
