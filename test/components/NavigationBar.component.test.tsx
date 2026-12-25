// @vitest-environment happy-dom
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRoutesStub, Outlet } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import NavigationBar from "~/components/NavigationBar";
import type { NavigationData } from "~/lib/navigation";
import { AppAbilityProvider } from "~/components/auth/AppAbility";
import {
  clearCachedCurrentUser,
  refreshCachedCurrentUser,
} from "~/lib/client-user-api";

const member = {
  id: "u1",
  name: "Alice",
  email: "alice@example.com",
  image: null,
  bio: null,
  roles: [],
  abilityRules: [],
  accountSetupCompletedAt: null,
};

let signedInUser: typeof member | null = member;
let unreadCount: () => Promise<Response>;

beforeEach(() => {
  signedInUser = member;
  unreadCount = async () => Response.json({ count: 3 });
  vi.stubGlobal("fetch", async (url: string) =>
    url === "/api/unread-conversation-count"
      ? unreadCount()
      : Response.json({ user: signedInUser }),
  );
});
afterEach(() => {
  clearCachedCurrentUser();
  vi.unstubAllGlobals();
});

const badges = () => screen.queryAllByLabelText("3 unread conversations");

function renderNavigationBar(navigation: NavigationData = { items: [] }) {
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () => (
        <AppAbilityProvider>
          <NavigationBar navigation={navigation} />
        </AppAbilityProvider>
      ),
    },
  ]);
  render(<Stub initialEntries={["/"]} />);
}

describe("NavigationBar unread messages", () => {
  it("doesn't carry the count over a sign-out and back in", async () => {
    await refreshCachedCurrentUser();
    renderNavigationBar();
    await waitFor(() => expect(badges().length).toBeGreaterThan(0));

    signedInUser = null;
    act(() => clearCachedCurrentUser());
    expect(badges()).toHaveLength(0);

    // Signed in again, with the new count still on its way.
    unreadCount = () => new Promise<Response>(() => {});
    signedInUser = member;
    await act(() => refreshCachedCurrentUser());

    expect(badges()).toHaveLength(0);
  });
});

describe("NavigationBar Admin link", () => {
  it("is shown to a user whose ability can access the admin area", async () => {
    signedInUser = {
      ...member,
      abilityRules: [{ action: "access", subject: "Admin" }],
    } as typeof member;
    renderNavigationBar();

    expect(await screen.findByRole("link", { name: "Admin" })).toHaveAttribute(
      "href",
      "/admin",
    );
  });

  it("is not shown to a signed-in user without that ability", async () => {
    renderNavigationBar();

    await screen.findByRole("link", { name: "My Account" });
    expect(screen.queryByRole("link", { name: "Admin" })).toBeNull();
  });

  it("follows the ability, not the role names", async () => {
    signedInUser = {
      ...member,
      roles: ["superadmin"],
    } as typeof member;
    renderNavigationBar();

    await screen.findByRole("link", { name: "My Account" });
    expect(screen.queryByRole("link", { name: "Admin" })).toBeNull();
  });
});

const menu: NavigationData = {
  items: [
    { type: "link", page: { slug: "about", title: "About SiS" } },
    {
      type: "link",
      page: { slug: "faq", title: "FAQ" },
      title: "Questions",
    },
    {
      type: "submenu",
      title: "Resources",
      links: [
        { path: "/posts", title: "Blog" },
        { path: "/classifieds", title: "Board", audience: "members" },
      ],
    },
  ],
};

describe("NavigationBar menu", () => {
  it("links a page by its slug, with the page's title or the menu's own", async () => {
    signedInUser = null;
    renderNavigationBar(menu);

    // The bar draws its items twice: the desktop menu and the mobile list.
    expect(
      (await screen.findAllByRole("link", { name: "About SiS" }))[0],
    ).toHaveAttribute("href", "/about");
    expect(
      screen.getAllByRole("link", { name: "Questions" })[0],
    ).toHaveAttribute("href", "/faq");
    expect(screen.queryByRole("link", { name: "FAQ" })).toBeNull();
  });

  it("hides what only members see from a visitor who isn't signed in", async () => {
    signedInUser = null;
    renderNavigationBar(menu);

    await screen.findAllByRole("link", { name: "Log In" });
    expect(screen.queryByRole("link", { name: "Board" })).toBeNull();
  });

  it("closes the mobile menu when a link in it navigates", async () => {
    signedInUser = null;
    const Stub = createRoutesStub([
      {
        path: "/",
        Component: () => (
          <AppAbilityProvider>
            <NavigationBar navigation={menu} />
            <Outlet />
          </AppAbilityProvider>
        ),
        children: [{ path: "about", Component: () => <p>About page</p> }],
      },
    ]);
    render(<Stub initialEntries={["/"]} />);
    const user = userEvent.setup();

    const toggle = await screen.findByRole("button", { name: "Menu" });
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");

    // The bar draws its items twice: the desktop menu, then the mobile list.
    await user.click(screen.getAllByRole("link", { name: "About SiS" })[1]);

    await screen.findByText("About page");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
  });
});
