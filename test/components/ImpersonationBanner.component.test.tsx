// @vitest-environment happy-dom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ImpersonationBanner } from "~/components/ImpersonationBanner";
import {
  clearCachedCurrentUser,
  refreshCachedCurrentUser,
} from "~/lib/client-user-api";

const member = {
  id: "u2",
  name: "Mo Member",
  email: "mo@example.com",
  image: null,
  bio: null,
  roles: [],
  abilityRules: [],
  accountSetupCompletedAt: null,
};

let currentUser: Record<string, unknown> | null;
let stopStatus: number;
let fetched: { url: string; method?: string }[];
const assign = vi.fn<(url: string) => void>();

beforeEach(() => {
  currentUser = null;
  stopStatus = 200;
  fetched = [];
  assign.mockReset();
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    fetched.push({ url, method: init?.method });
    if (url === "/api/current-user")
      return Response.json({ user: currentUser });
    return new Response("{}", { status: stopStatus });
  });
  Object.defineProperty(window, "location", {
    value: { ...window.location, assign },
    writable: true,
  });
});

afterEach(() => {
  cleanup();
  clearCachedCurrentUser();
  vi.unstubAllGlobals();
});

async function renderBanner() {
  render(<ImpersonationBanner />);
  await act(async () => {
    await refreshCachedCurrentUser();
  });
}

describe("ImpersonationBanner", () => {
  it("is not there for a signed-out visitor", async () => {
    await renderBanner();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("is not there for an ordinary session", async () => {
    currentUser = { ...member, impersonatedBy: null };
    await renderBanner();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("says who you are, who you are viewing as, and that it is read-only", async () => {
    currentUser = {
      ...member,
      impersonatedBy: { id: "a1", name: "Ada Admin" },
    };
    await renderBanner();

    const banner = await screen.findByRole("status");
    expect(banner).toHaveTextContent("You are Ada Admin");
    expect(banner).toHaveTextContent("viewing the site as Mo Member");
    expect(banner).toHaveTextContent("read-only");
  });

  it("stops, then returns to the member's admin page as the admin", async () => {
    currentUser = {
      ...member,
      impersonatedBy: { id: "a1", name: "Ada Admin" },
    };
    await renderBanner();

    await userEvent.click(
      await screen.findByRole("button", { name: /stop viewing as them/i }),
    );

    await waitFor(() => expect(assign).toHaveBeenCalledWith("/admin/users/u2"));
    expect(fetched).toContainEqual({
      url: "/api/auth/admin/stop-impersonating",
      method: "POST",
    });
  });

  it("stays put and says so when stopping fails", async () => {
    currentUser = {
      ...member,
      impersonatedBy: { id: "a1", name: "Ada Admin" },
    };
    stopStatus = 500;
    await renderBanner();

    await userEvent.click(
      await screen.findByRole("button", { name: /stop viewing as them/i }),
    );

    expect(await screen.findByText(/couldn't stop/i)).toBeInTheDocument();
    expect(assign).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: /stop viewing as them/i }),
    ).toBeEnabled();
  });
});
