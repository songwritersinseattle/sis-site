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

describe("NavigationBar Admin menu", () => {
  const adminMenu = () => screen.queryByRole("button", { name: "Admin" });

  async function adminMenuTitles(subjects: string[]) {
    signedInUser = {
      ...member,
      abilityRules: [
        { action: "access", subject: "Admin" },
        ...subjects.map((subject) => ({ action: "manage", subject })),
      ],
    } as unknown as typeof member;
    renderNavigationBar();
    // The bar draws its items twice; the first is the mobile list, whose
    // links are in the page whether or not it is open.
    const [button] = await screen.findAllByRole("button", { name: "Admin" });
    return [...button!.nextElementSibling!.querySelectorAll("a")].map(
      (link) => link.textContent,
    );
  }

  it("lists every group A to Z for someone who can manage them all", async () => {
    expect(
      await adminMenuTitles([
        "Banner",
        "ClassifiedCategory",
        "Coupon",
        "EventCategory",
        "EventSeries",
        "NavigationItem",
        "Page",
        "Post",
        "Term",
        "User",
      ]),
    ).toEqual(["Classifieds", "CMS", "Events", "Users"]);
  });

  it("lists only the groups with something the user can manage", async () => {
    expect(await adminMenuTitles(["Banner"])).toEqual(["CMS"]);
  });

  it("is not shown to a signed-in user without admin access", async () => {
    renderNavigationBar();

    await screen.findByRole("link", { name: "My Account" });
    expect(adminMenu()).toBeNull();
  });

  it("follows the ability, not the role names", async () => {
    signedInUser = { ...member, roles: ["superadmin"] } as typeof member;
    renderNavigationBar();

    await screen.findByRole("link", { name: "My Account" });
    expect(adminMenu()).toBeNull();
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
