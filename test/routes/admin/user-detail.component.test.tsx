// @vitest-environment happy-dom
import {
  describe,
  it,
  expect,
  vi,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMongoAbility } from "@casl/ability";
import { AbilityProvider } from "@casl/react";
import { createRoutesStub } from "react-router";
import UserDetail from "~/routes/admin/user-detail";
import { defineAbilitiesFor } from "~/lib/abilities";
import { setupDb, teardownDb, resetDb, rollbackDb } from "~/test/db";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

// ── fixtures ─────────────────────────────────────────────────────────────────

const baseUser = {
  id: "u2",
  name: "Bob Smith",
  email: "bob@example.com",
  bio: null as string | null,
  image: null as string | null,
  roles: ["superadmin" as const],
  emailVerified: true,
  banned: false as boolean | null,
  banReason: null as string | null,
  createdAt: new Date("2024-01-15"),
};

type LoaderData = { user: typeof baseUser; currentUserId: string };

// ── helpers ───────────────────────────────────────────────────────────────────

/** What the page's `<CanOne>` sees: the viewer's real rules. */
function abilityFor(viewer: { id: string; roles: string[] }) {
  return createMongoAbility(defineAbilitiesFor(viewer).rules);
}

function renderDetail(
  loaderData: LoaderData,
  viewer = { id: loaderData.currentUserId, roles: ["superadmin"] },
) {
  const Stub = createRoutesStub([
    {
      path: "/admin/users/:userId",
      Component: UserDetail,
      HydrateFallback: () => null,
      loader: () => ({ links: [], ...loaderData }),
    },
  ]);
  render(
    <AbilityProvider value={abilityFor(viewer)}>
      <Stub initialEntries={["/admin/users/u2"]} />
    </AbilityProvider>,
  );
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe("UserDetail component", () => {
  it("renders the user's name and email", async () => {
    renderDetail({ user: baseUser, currentUserId: "u1" });
    expect(
      await screen.findByRole("heading", { name: "Bob Smith" }),
    ).toBeInTheDocument();
    expect(screen.getByText("bob@example.com")).toBeInTheDocument();
  });

  it("shows a breadcrumb trail back to the users list", async () => {
    renderDetail({ user: baseUser, currentUserId: "u1" });
    const trail = within(
      await screen.findByRole("navigation", { name: "Breadcrumb" }),
    );
    expect(trail.getByRole("link", { name: "Admin" })).toHaveAttribute(
      "href",
      "/admin",
    );
    expect(trail.getByRole("link", { name: "Users" })).toHaveAttribute(
      "href",
      "/admin/users",
    );
    expect(trail.getByText("Bob Smith")).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("shows Verified when the user's email is verified", async () => {
    renderDetail({ user: baseUser, currentUserId: "u1" });
    expect(await screen.findByText("Verified")).toBeInTheDocument();
  });

  it("shows Not verified when the user's email is not verified", async () => {
    renderDetail({
      user: { ...baseUser, emailVerified: false },
      currentUserId: "u1",
    });
    expect(await screen.findByText("Not verified")).toBeInTheDocument();
  });

  it('shows "Mark as Unverified" button when email is verified', async () => {
    renderDetail({ user: baseUser, currentUserId: "u1" });
    expect(
      await screen.findByRole("button", { name: "Mark as Unverified" }),
    ).toBeInTheDocument();
  });

  it('shows "Mark as Verified" button when email is not verified', async () => {
    renderDetail({
      user: { ...baseUser, emailVerified: false },
      currentUserId: "u1",
    });
    expect(
      await screen.findByRole("button", { name: "Mark as Verified" }),
    ).toBeInTheDocument();
  });

  it("pre-fills the profile form with the target user's name and bio", async () => {
    renderDetail({
      user: { ...baseUser, bio: "Loves jazz." },
      currentUserId: "u1",
    });
    expect(await screen.findByDisplayValue("Bob Smith")).toBeInTheDocument();
    expect(await screen.findByText("Loves jazz.")).toBeInTheDocument();
  });

  it("renders a checkbox for each role", async () => {
    renderDetail({ user: baseUser, currentUserId: "u1" });
    expect(
      await screen.findByRole("checkbox", { name: "superadmin" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("checkbox", { name: "showcase_request_admin" }),
    ).toBeInTheDocument();
  });

  it("checks the checkbox for roles the user already has", async () => {
    renderDetail({
      user: { ...baseUser, roles: ["superadmin"] },
      currentUserId: "u1",
    });
    const superadminBox = await screen.findByRole("checkbox", {
      name: "superadmin",
    });
    const otherBox = screen.getByRole("checkbox", {
      name: "showcase_request_admin",
    });
    expect(superadminBox).toBeChecked();
    expect(otherBox).not.toBeChecked();
  });

  it("disables the superadmin checkbox when viewing one's own account", async () => {
    renderDetail({ user: { ...baseUser, id: "u1" }, currentUserId: "u1" });
    const superadminBox = await screen.findByRole("checkbox", {
      name: "superadmin",
    });
    expect(superadminBox).toBeDisabled();
  });

  it("does not disable the superadmin checkbox when viewing another user", async () => {
    renderDetail({ user: baseUser, currentUserId: "u1" });
    const superadminBox = await screen.findByRole("checkbox", {
      name: "superadmin",
    });
    expect(superadminBox).not.toBeDisabled();
  });

  it("shows the Delete User button when viewing another user's account", async () => {
    renderDetail({ user: baseUser, currentUserId: "u1" });
    expect(
      await screen.findByRole("button", { name: "Delete User" }),
    ).toBeInTheDocument();
  });

  it("shows a self-delete prevention message and hides the Delete button for own account", async () => {
    renderDetail({ user: { ...baseUser, id: "u1" }, currentUserId: "u1" });
    expect(
      await screen.findByText("You cannot delete your own account."),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Delete User" }),
    ).not.toBeInTheDocument();
  });

  it("shows Suspend Account for an active user", async () => {
    renderDetail({ user: baseUser, currentUserId: "u1" });
    expect(
      await screen.findByRole("button", { name: "Suspend Account" }),
    ).toBeInTheDocument();
  });

  it("shows Reactivate Account for a suspended user", async () => {
    renderDetail({
      user: { ...baseUser, banned: true },
      currentUserId: "u1",
    });
    expect(
      await screen.findByRole("button", { name: "Reactivate Account" }),
    ).toBeInTheDocument();
  });

  it("hides the suspend button for one's own account", async () => {
    renderDetail({ user: { ...baseUser, id: "u1" }, currentUserId: "u1" });
    expect(
      await screen.findByText("You cannot suspend your own account."),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Suspend Account" }),
    ).not.toBeInTheDocument();
  });

  describe("viewing as the member (#654)", () => {
    const viewAs = () => screen.queryByRole("button", { name: /^view as /i });

    it("offers it to a superadmin for an ordinary member", async () => {
      renderDetail({
        user: { ...baseUser, roles: [] as never },
        currentUserId: "u1",
      });
      await screen.findByRole("heading", { name: "Bob Smith" });
      expect(
        screen.getByRole("button", { name: "View as Bob Smith" }),
      ).toBeInTheDocument();
    });

    it("doesn't offer it for another superadmin", async () => {
      renderDetail({ user: baseUser, currentUserId: "u1" });
      await screen.findByRole("heading", { name: "Bob Smith" });
      expect(viewAs()).not.toBeInTheDocument();
    });

    it("doesn't offer it for yourself", async () => {
      renderDetail(
        { user: { ...baseUser, roles: [] as never }, currentUserId: "u2" },
        { id: "u2", roles: ["superadmin"] },
      );
      await screen.findByRole("heading", { name: "Bob Smith" });
      expect(viewAs()).not.toBeInTheDocument();
    });

    it("doesn't offer it to anyone who couldn't use it", async () => {
      renderDetail(
        { user: { ...baseUser, roles: [] as never }, currentUserId: "u1" },
        { id: "u1", roles: ["banner_admin"] },
      );
      await screen.findByRole("heading", { name: "Bob Smith" });
      expect(viewAs()).not.toBeInTheDocument();
    });

    describe("starting it", () => {
      const assign = vi.fn<(url: string) => void>();
      let requests: { url: string; body?: unknown }[];
      let status: number;

      beforeEach(() => {
        assign.mockReset();
        requests = [];
        status = 200;
        vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
          requests.push({
            url,
            body: init?.body ? JSON.parse(String(init.body)) : undefined,
          });
          if (url === "/api/current-user") return Response.json({ user: null });
          return status === 200
            ? Response.json({ ok: true })
            : Response.json(
                { message: "You can't view the site as this user." },
                { status },
              );
        });
        Object.defineProperty(window, "location", {
          value: { ...window.location, assign },
          writable: true,
        });
      });
      afterEach(() => vi.unstubAllGlobals());

      async function clickViewAs() {
        renderDetail({
          user: { ...baseUser, roles: [] as never },
          currentUserId: "u1",
        });
        await userEvent.click(
          await screen.findByRole("button", { name: "View as Bob Smith" }),
        );
      }

      it("asks the server for that member's session, then loads the site as them", async () => {
        await clickViewAs();

        await waitFor(() => expect(assign).toHaveBeenCalledWith("/"));
        expect(requests).toContainEqual({
          url: "/api/auth/impersonation/start",
          body: { userId: "u2" },
        });
      });

      it("shows the server's reason and stays here when refused", async () => {
        status = 403;
        await clickViewAs();

        expect(
          await screen.findByText("You can't view the site as this user."),
        ).toBeInTheDocument();
        expect(assign).not.toHaveBeenCalled();
      });
    });
  });
});
