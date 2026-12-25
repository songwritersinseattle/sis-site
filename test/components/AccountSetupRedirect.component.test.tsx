// @vitest-environment happy-dom
import { render, screen } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccountSetupRedirect } from "~/components/AccountSetupRedirect";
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
};
const needsSetup = { ...member, accountSetupCompletedAt: null };
const finishedSetup = {
  ...member,
  accountSetupCompletedAt: "2026-12-01T00:00:00.000Z",
};

const fetchMock = vi.fn<() => Promise<Response>>();
const serverSays = (user: unknown) =>
  fetchMock.mockImplementation(async () => Response.json({ user }));

beforeEach(() => vi.stubGlobal("fetch", fetchMock));
afterEach(() => {
  clearCachedCurrentUser();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

/** Renders the home page for a browser that last saw `cached`. */
async function visitHome(cached: unknown, current: unknown) {
  serverSays(cached);
  await refreshCachedCurrentUser();
  serverSays(current);

  const page = (name: string) => () => (
    <>
      <AccountSetupRedirect />
      <h1>{name}</h1>
    </>
  );
  const Stub = createRoutesStub([
    { path: "/", Component: page("Home") },
    { path: "/account-setup", Component: page("Setup") },
  ]);
  render(<Stub />);
}

/** Long enough for any session check and navigation to have happened. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

describe("AccountSetupRedirect", () => {
  it("sends a member who still needs setup to it", async () => {
    await visitHome(needsSetup, needsSetup);

    expect(await screen.findByText("Setup")).toBeInTheDocument();
    await settle();
    // Checking the session mustn't set itself off again.
    expect(fetchMock.mock.calls.length).toBeLessThan(5);
  });

  it("leaves a member alone who finished setup since the browser last asked", async () => {
    await visitHome(needsSetup, finishedSetup);
    await settle();

    expect(screen.getByText("Home")).toBeInTheDocument();
  });

  it("leaves a signed-out visitor alone", async () => {
    await visitHome(null, null);
    await settle();

    expect(screen.getByText("Home")).toBeInTheDocument();
  });
});
