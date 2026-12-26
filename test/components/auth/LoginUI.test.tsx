// @vitest-environment happy-dom
import { vi, describe, it, expect, afterEach } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRoutesStub } from "react-router";
import { authClient } from "~/test/authClient";
import LoginUI from "~/components/auth/LoginUI";

const {
  email: mockSignInEmail,
  social: mockSignInSocial,
  passkey: mockSignInPasskey,
} = authClient.signIn;

/** The real passkey detection asks the browser, which here has no WebAuthn. */
function supportPasskeyAutofill() {
  vi.stubGlobal(
    "PublicKeyCredential",
    Object.assign(function PublicKeyCredential() {}, {
      isConditionalMediationAvailable: async () => true,
    }),
  );
}

/** Answers the requests the login page and the current-user cache make. */
function stubFetch(providerHint: string | null = null) {
  const fetchMock = vi.fn<(url: string) => Promise<Response>>(async (url) =>
    Response.json(
      url === "/api/current-user" ? { user: null } : { provider: providerHint },
    ),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(cleanup);

const user = userEvent.setup();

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
    stubFetch();
    renderPage("/login?redirect=%2Fevents%2F1");

    await fillAndSubmitCredentials();

    expect(await screen.findByText("Event page")).toBeInTheDocument();
  });

  it("navigates home when no redirect param is present", async () => {
    mockSignInEmail.mockResolvedValue({ error: null });
    stubFetch();
    renderPage("/login");

    await fillAndSubmitCredentials();

    expect(await screen.findByText("Home page")).toBeInTheDocument();
  });

  it("refreshes the cached current user before navigating away", async () => {
    mockSignInEmail.mockResolvedValue({ error: null });
    const fetchMock = stubFetch();
    renderPage("/login");

    await fillAndSubmitCredentials();

    await screen.findByText("Home page");
    expect(fetchMock).toHaveBeenCalledWith("/api/current-user");
  });

  it("does not navigate away when login fails", async () => {
    mockSignInEmail.mockResolvedValue({ error: { message: "Bad password" } });
    const fetchMock = stubFetch();
    renderPage("/login?redirect=%2Fevents%2F1");

    await fillAndSubmitCredentials();

    expect(await screen.findByText("Bad password")).toBeInTheDocument();
    expect(screen.queryByText("Event page")).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith("/api/current-user");
  });

  it("shows a provider hint instead of the raw error when the email is registered via a social provider only", async () => {
    mockSignInEmail.mockResolvedValue({ error: { message: "Bad password" } });
    stubFetch("google");
    renderPage("/login");

    await fillAndSubmitCredentials();

    expect(
      await screen.findByText(/This email is registered via Google/),
    ).toBeInTheDocument();
  });

  it("points an unclaimed account's owner at Forgot password instead of the raw error", async () => {
    mockSignInEmail.mockResolvedValue({ error: { message: "Bad password" } });
    stubFetch("unclaimed");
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
    stubFetch();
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
    supportPasskeyAutofill();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    mockSignInPasskey.mockResolvedValue({ error: null } as any);
    stubFetch();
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
    supportPasskeyAutofill();
    const fetchMock = stubFetch();
    mockSignInPasskey.mockResolvedValue({
      error: { message: "No passkey found" },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    renderPage("/login");

    await screen.findByLabelText("Email");
    expect(mockSignInPasskey).toHaveBeenCalledWith({ autoFill: true });
    expect(screen.queryByText("No passkey found")).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
