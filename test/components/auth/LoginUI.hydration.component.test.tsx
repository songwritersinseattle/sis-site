// @vitest-environment happy-dom
import { act, screen } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { describe, expect, it, vi } from "vitest";
import LoginUI from "~/components/auth/LoginUI";

vi.mock("~/lib/auth-client", () => ({ authClient: { signIn: {} } }));
vi.mock("@simplewebauthn/browser", () => ({
  browserSupportsWebAuthnAutofill: async () => false,
}));

const Stub = createRoutesStub([
  {
    path: "/login",
    Component: () => <LoginUI hasFacebook={false} hasApple={false} />,
  },
]);

describe("LoginUI on the prerendered page", () => {
  it("shows an OAuth error after hydrating markup built without it", async () => {
    const container = document.body.appendChild(document.createElement("div"));
    container.innerHTML = renderToString(<Stub initialEntries={["/login"]} />);
    const onRecoverableError = vi.fn<(error: unknown) => void>();

    const root = await act(async () =>
      hydrateRoot(
        container,
        <Stub initialEntries={["/login?error=account_not_linked"]} />,
        { onRecoverableError },
      ),
    );

    expect(
      screen.getByText(/couldn't automatically connect that account/),
    ).toBeInTheDocument();
    expect(onRecoverableError).not.toHaveBeenCalled();

    act(() => root.unmount());
    container.remove();
  });
});
