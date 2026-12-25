// @vitest-environment happy-dom
import { vi, describe, it, expect, afterEach, beforeEach } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRoutesStub } from "react-router";
import type { authClient } from "~/lib/auth-client";
import type { refreshCachedCurrentUser } from "~/lib/client-user-api";
import LoginUI from "~/components/auth/LoginUI";

const {
  mockSignInEmail,
  mockSignInSocial,
  mockSignInPasskey,
  mockRefreshCachedCurrentUser,
  mockBrowserSupportsWebAuthnAutofill,
} = vi.hoisted(() => ({
  mockSignInEmail: vi.fn<typeof authClient.signIn.email>(),
  mockSignInSocial: vi.fn<typeof authClient.signIn.social>(),
  mockSignInPasskey: vi.fn<typeof authClient.signIn.passkey>(),
  mockRefreshCachedCurrentUser: vi.fn<typeof refreshCachedCurrentUser>(),
  // Real detection always resolves false in happy-dom (no WebAuthn API), so
  // this is mocked to let tests exercise the "browser supports it" path too.
  mockBrowserSupportsWebAuthnAutofill: vi.fn<() => Promise<boolean>>(),
}));

vi.mock("~/lib/auth-client", () => ({
  authClient: {
    signIn: {
      email: mockSignInEmail,
      social: mockSignInSocial,
      passkey: mockSignInPasskey,
    },
  },
}));

vi.mock("~/lib/client-user-api", () => ({
  refreshCachedCurrentUser: mockRefreshCachedCurrentUser,
}));

vi.mock("@simplewebauthn/browser", () => ({
  browserSupportsWebAuthnAutofill: mockBrowserSupportsWebAuthnAutofill,
}));

afterEach(() => {
  cleanup();
  mockSignInEmail.mockReset();
  mockSignInSocial.mockReset();
  mockSignInPasskey.mockReset();
  mockRefreshCachedCurrentUser.mockReset();
  mockBrowserSupportsWebAuthnAutofill.mockReset();
  vi.unstubAllGlobals();
});

// Every existing test assumes no silent autofill attempt happens — only the
// tests that opt in below (via mockResolvedValue(true)) exercise that path.
beforeEach(() => {
  mockBrowserSupportsWebAuthnAutofill.mockResolvedValue(false);
});

const user = userEvent.setup();

function stubProviderHintFetch(provider: string | null = null) {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      json: () => Promise.resolve({ provider }),
    }),
  );
}

function renderPage(
  initialEntry: string,
  props: { hasFacebook?: boolean; hasApple?: boolean } = {},
) {
  const Stub = createRoutesStub([
    {
      path: "/login",
      Component: () => (
        <LoginUI
          hasFacebook={props.hasFacebook ?? false}
          hasApple={props.hasApple ?? false}
        />
      ),
      HydrateFallback: () => null,
    },
    {
      path: "/events/1",
      Component: () => <div>Event page</div>,
    },
    {
      path: "/",
      Component: () => <div>Home page</div>,
    },
  ]);
  render(<Stub initialEntries={[initialEntry]} />);
}

async function fillAndSubmitCredentials() {
  await user.type(screen.getByLabelText("Email"), "a@b.com");
  await user.type(screen.getByLabelText("Password"), "secret");
  await user.click(screen.getByRole("button", { name: "Log in" }));
}

describe("LoginUI", () => {
  it("navigates to the ?redirect= target after a successful email/password login", async () => {
    mockSignInEmail.mockResolvedValue({ error: null });
    mockRefreshCachedCurrentUser.mockResolvedValue(null);
    renderPage("/login?redirect=%2Fevents%2F1");

    await fillAndSubmitCredentials();

    expect(await screen.findByText("Event page")).toBeInTheDocument();
  });

  it("navigates home when no redirect param is present", async () => {
    mockSignInEmail.mockResolvedValue({ error: null });
    mockRefreshCachedCurrentUser.mockResolvedValue(null);
    renderPage("/login");

    await fillAndSubmitCredentials();

    expect(await screen.findByText("Home page")).toBeInTheDocument();
  });

  it("refreshes the cached current user before navigating away", async () => {
    mockSignInEmail.mockResolvedValue({ error: null });
    mockRefreshCachedCurrentUser.mockResolvedValue(null);
    renderPage("/login");

    await fillAndSubmitCredentials();

    await screen.findByText("Home page");
    expect(mockRefreshCachedCurrentUser).toHaveBeenCalledTimes(1);
  });

  it("does not navigate away when login fails", async () => {
    mockSignInEmail.mockResolvedValue({ error: { message: "Bad password" } });
    stubProviderHintFetch(null);
    renderPage("/login?redirect=%2Fevents%2F1");

    await fillAndSubmitCredentials();

    expect(await screen.findByText("Bad password")).toBeInTheDocument();
    expect(screen.queryByText("Event page")).not.toBeInTheDocument();
    expect(mockRefreshCachedCurrentUser).not.toHaveBeenCalled();
  });

  it("shows a provider hint instead of the raw error when the email is registered via a social provider only", async () => {
    mockSignInEmail.mockResolvedValue({ error: { message: "Bad password" } });
    stubProviderHintFetch("google");
    renderPage("/login");

    await fillAndSubmitCredentials();

    expect(
      await screen.findByText(/This email is registered via Google/),
    ).toBeInTheDocument();
  });

  it("points an unclaimed account's owner at Forgot password instead of the raw error", async () => {
    mockSignInEmail.mockResolvedValue({ error: { message: "Bad password" } });
    stubProviderHintFetch("unclaimed");
    renderPage("/login");

    await fillAndSubmitCredentials();

    expect(
      await screen.findByText(/no password has been set yet/),
    ).toBeInTheDocument();
    expect(screen.queryByText("Bad password")).not.toBeInTheDocument();
  });

  it("passes the redirect target as callbackURL to Google sign-in", async () => {
    renderPage("/login?redirect=%2Fevents%2F1");

    await user.click(
      screen.getByRole("button", { name: /Log in with Google/ }),
    );

    expect(mockSignInSocial).toHaveBeenCalledWith({
      provider: "google",
      callbackURL: "/events/1",
    });
  });

  it("passes '/' as the Google sign-in callbackURL when no redirect param is present", async () => {
    renderPage("/login");

    await user.click(
      screen.getByRole("button", { name: /Log in with Google/ }),
    );

    expect(mockSignInSocial).toHaveBeenCalledWith({
      provider: "google",
      callbackURL: "/",
    });
  });

  it("hides Facebook and Apple buttons when those providers aren't configured", async () => {
    renderPage("/login");

    expect(
      screen.queryByRole("button", { name: /Log in with Facebook/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Log in with Apple/ }),
    ).not.toBeInTheDocument();
  });

  it("shows Facebook and Apple buttons and passes callbackURL through when configured", async () => {
    renderPage("/login?redirect=%2Fevents%2F1", {
      hasFacebook: true,
      hasApple: true,
    });

    await user.click(
      screen.getByRole("button", { name: /Log in with Facebook/ }),
    );
    expect(mockSignInSocial).toHaveBeenCalledWith({
      provider: "facebook",
      callbackURL: "/events/1",
    });

    await user.click(screen.getByRole("button", { name: /Log in with Apple/ }));
    expect(mockSignInSocial).toHaveBeenCalledWith({
      provider: "apple",
      callbackURL: "/events/1",
    });
  });

  it("navigates to the redirect target after a successful passkey login", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    mockSignInPasskey.mockResolvedValue({ error: null } as any);
    mockRefreshCachedCurrentUser.mockResolvedValue(null);
    renderPage("/login?redirect=%2Fevents%2F1");

    await user.click(
      screen.getByRole("button", { name: /Log in with a passkey/ }),
    );

    expect(await screen.findByText("Event page")).toBeInTheDocument();
  });

  it("shows an error when passkey login fails", async () => {
    mockSignInPasskey.mockResolvedValue({
      error: { message: "No passkey found" },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    renderPage("/login");

    await user.click(
      screen.getByRole("button", { name: /Log in with a passkey/ }),
    );

    expect(await screen.findByText("No passkey found")).toBeInTheDocument();
  });

  it("shows a friendly message for a known OAuth error redirected back from better-auth", async () => {
    renderPage("/login?error=account_not_linked");

    expect(
      await screen.findByText(/couldn't automatically connect that account/),
    ).toBeInTheDocument();
  });

  it("shows a generic message for an unrecognized OAuth error code", async () => {
    renderPage("/login?error=some_new_error_code");

    expect(
      await screen.findByText(/Something went wrong signing you in/),
    ).toBeInTheDocument();
  });

  it("silently attempts a passkey autofill login on mount when the browser supports it, and navigates on success", async () => {
    mockBrowserSupportsWebAuthnAutofill.mockResolvedValue(true);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    mockSignInPasskey.mockResolvedValue({ error: null } as any);
    mockRefreshCachedCurrentUser.mockResolvedValue(null);
    renderPage("/login?redirect=%2Fevents%2F1");

    expect(await screen.findByText("Event page")).toBeInTheDocument();
    expect(mockSignInPasskey).toHaveBeenCalledWith({ autoFill: true });
  });

  it("does not attempt a passkey autofill login when the browser doesn't support it", async () => {
    renderPage("/login");

    await screen.findByLabelText("Email");
    expect(mockSignInPasskey).not.toHaveBeenCalled();
  });

  it("does not show an error or navigate when the silent autofill attempt finds no passkey", async () => {
    mockBrowserSupportsWebAuthnAutofill.mockResolvedValue(true);
    mockSignInPasskey.mockResolvedValue({
      error: { message: "No passkey found" },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    renderPage("/login");

    await screen.findByLabelText("Email");
    expect(mockSignInPasskey).toHaveBeenCalledWith({ autoFill: true });
    expect(screen.queryByText("No passkey found")).not.toBeInTheDocument();
    expect(mockRefreshCachedCurrentUser).not.toHaveBeenCalled();
  });
});
