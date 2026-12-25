// @vitest-environment happy-dom
import { act, screen } from "@testing-library/react";
import type { ComponentType } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { describe, expect, it, vi } from "vitest";
import ForgotPasswordUI from "~/components/auth/ForgotPasswordUI";
import LoginUI from "~/components/auth/LoginUI";
import ResetPasswordUI from "~/components/auth/ResetPasswordUI";
import SignupPasskeyUI from "~/components/auth/SignupPasskeyUI";
import SignupUI from "~/components/auth/SignupUI";
import MyAccountSecurity from "~/routes/my-account/security";

vi.mock("~/lib/db", () => ({ db: {} }));
vi.mock("~/lib/auth.server", () => ({ auth: {} }));
vi.mock("~/lib/auth-client", () => ({ authClient: { signIn: {} } }));
vi.mock("@simplewebauthn/browser", () => ({
  browserSupportsWebAuthnAutofill: async () => false,
}));

const securityData = {
  email: "alice@example.com",
  emailChangeLinkError: null,
  hasPassword: true,
  googleLinkedAt: null,
  hasFacebook: false,
  facebookLinkedAt: null,
  hasApple: false,
  appleLinkedAt: null,
  passkeys: [],
};
const forms: { name: string; Component: ComponentType; button: string }[] = [
  {
    name: "log in",
    Component: () => <LoginUI hasFacebook={false} hasApple={false} />,
    button: "Log in",
  },
  {
    name: "sign up",
    Component: () => (
      <SignupUI turnstileSiteKey={null} hasFacebook={false} hasApple={false} />
    ),
    button: "Create account",
  },
  {
    name: "passkey sign-up",
    Component: () => <SignupPasskeyUI turnstileSiteKey={null} />,
    button: "Continue",
  },
  {
    name: "forgot password",
    Component: ForgotPasswordUI,
    button: "Send reset link",
  },
  {
    name: "reset password",
    Component: ResetPasswordUI,
    button: "Reset password",
  },
  {
    name: "change password",
    // @ts-expect-error: Route.ComponentProps matches type doesn't align with stub
    Component: MyAccountSecurity,
    button: "Change password",
  },
];

// A browser submits a form natively until React hydrates it, which for a form
// with no method means a GET with every field in the URL.
describe.each(forms)("$name form before hydration", ({ Component, button }) => {
  const Stub = createRoutesStub([{ id: "form", path: "/", Component }]);
  const page = (
    <Stub
      initialEntries={["/?token=abc"]}
      hydrationData={{ loaderData: { form: securityData } }}
    />
  );

  function serverRender() {
    const container = document.createElement("div");
    container.innerHTML = renderToString(page);
    document.body.replaceChildren(container);
    return container;
  }
  const submitButton = () =>
    screen.getByRole<HTMLButtonElement>("button", { name: button });

  it("can't be submitted, and would never use the URL", () => {
    serverRender();

    expect(submitButton()).toBeDisabled();
    expect(submitButton().form).toHaveAttribute("method", "post");
  });

  it("can be submitted once hydrated", async () => {
    const container = serverRender();

    const root = await act(async () => hydrateRoot(container, page));

    expect(submitButton()).toBeEnabled();
    act(() => root.unmount());
  });
});
