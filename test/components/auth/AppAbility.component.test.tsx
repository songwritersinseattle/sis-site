// @vitest-environment happy-dom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { z } from "zod";
import type { CurrentUserResponseData } from "~/lib/api-types/current-user";
import {
  AppAbilityProvider,
  CanAll,
  CanOne,
} from "~/components/auth/AppAbility";
import {
  clearCachedCurrentUser,
  refreshCachedCurrentUser,
} from "~/lib/client-user-api";

type CurrentUser = z.infer<typeof CurrentUserResponseData>;

const editor: CurrentUser = {
  id: "u1",
  name: "Alice",
  email: "alice@example.com",
  image: null,
  bio: null,
  roles: ["superadmin"],
  abilityRules: [
    { action: "manage", subject: ["Page", "Post", "Term", "NavigationItem"] },
  ],
  accountSetupCompletedAt: null,
};

let signedInUser: CurrentUser | null;

beforeEach(() => {
  signedInUser = null;
  vi.stubGlobal("fetch", async () => Response.json({ user: signedInUser }));
});

afterEach(() => {
  cleanup();
  clearCachedCurrentUser();
  vi.unstubAllGlobals();
});

function renderGatedPage() {
  return render(
    <AppAbilityProvider>
      <CanAll action="update" type="Page">
        <p>Edit this page</p>
      </CanAll>
      <CanAll action="update" type="Post">
        <p>Edit this post</p>
      </CanAll>
    </AppAbilityProvider>,
  );
}

describe("AppAbilityProvider", () => {
  it("shows nothing gated to an anonymous visitor", async () => {
    renderGatedPage();

    await act(async () => {
      await refreshCachedCurrentUser();
    });

    expect(screen.queryByText("Edit this page")).not.toBeInTheDocument();
    expect(screen.queryByText("Edit this post")).not.toBeInTheDocument();
  });

  it("shows what the server's rules allow once the user is known", async () => {
    signedInUser = editor;
    renderGatedPage();

    await waitFor(() =>
      expect(screen.getByText("Edit this page")).toBeInTheDocument(),
    );
    expect(screen.getByText("Edit this post")).toBeInTheDocument();
  });

  it("takes it away again on logout, without remounting", async () => {
    signedInUser = editor;
    renderGatedPage();
    await waitFor(() =>
      expect(screen.getByText("Edit this page")).toBeInTheDocument(),
    );

    act(() => clearCachedCurrentUser());

    await waitFor(() =>
      expect(screen.queryByText("Edit this page")).not.toBeInTheDocument(),
    );
  });

  it("follows the rules, not the role names", async () => {
    signedInUser = {
      ...editor,
      roles: ["superadmin"],
      abilityRules: [{ action: "read", subject: "Page" }],
    };
    render(
      <AppAbilityProvider>
        <CanAll action="read" type="Page">
          <p>Read</p>
        </CanAll>
        <CanAll action="update" type="Page">
          <p>Update</p>
        </CanAll>
      </AppAbilityProvider>,
    );

    await waitFor(() => expect(screen.getByText("Read")).toBeInTheDocument());
    expect(screen.queryByText("Update")).not.toBeInTheDocument();
  });

  it("tells a rule about one record from a rule about all of them", async () => {
    signedInUser = {
      ...editor,
      abilityRules: [
        {
          action: "update",
          subject: "Post",
          conditions: { authorId: "u1" },
        },
      ],
    };
    render(
      <AppAbilityProvider>
        <CanAll action="update" type="Post">
          <p>All posts</p>
        </CanAll>
        <CanOne action="update" type="Post" record={{ authorId: "u1" }}>
          <p>Your post</p>
        </CanOne>
        <CanOne action="update" type="Post" record={{ authorId: "u2" }}>
          <p>Someone else's post</p>
        </CanOne>
      </AppAbilityProvider>,
    );

    await waitFor(() =>
      expect(screen.getByText("Your post")).toBeInTheDocument(),
    );
    expect(screen.queryByText("All posts")).not.toBeInTheDocument();
    expect(screen.queryByText("Someone else's post")).not.toBeInTheDocument();
  });
});
