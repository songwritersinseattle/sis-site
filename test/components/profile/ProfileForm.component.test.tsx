// @vitest-environment happy-dom
import { createMongoAbility } from "@casl/ability";
import { AbilityProvider } from "@casl/react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentType } from "react";
import { createRoutesStub } from "react-router";
import { describe, expect, it } from "vitest";
import {
  profileFormSchema,
  serverValidateProfile,
} from "~/components/profile/ProfileForm";
import { formStateFromError } from "~/lib/formErrors";
import UserDetail from "~/routes/admin/user-detail";
import MyAccountProfile from "~/routes/my-account/profile";

const user = {
  id: "u2",
  name: "Bob Smith",
  email: "bob@example.com",
  bio: null,
  image: null,
  roles: [],
  emailVerified: true,
  banned: false,
  banReason: null,
  profileVisibility: "members",
  mailingListOptIn: false,
  createdAt: new Date("2024-01-15"),
};

const loaderData = {
  user,
  links: [],
  currentUserId: "u1",
  enabledNotificationTypes: [],
  visibleNotificationTypes: [],
};

// Validates as the real actions do, without saving anything.
async function action({ request }: { request: Request }) {
  try {
    profileFormSchema.parse(
      await serverValidateProfile(await request.formData()),
    );
    return { ok: true };
  } catch (e) {
    return { profileFormState: formStateFromError(e) };
  }
}

describe.each([
  ["my account", MyAccountProfile],
  ["admin user", UserDetail],
])("profile form on the %s page", (_name, Page) => {
  async function renderPage() {
    const Stub = createRoutesStub([
      {
        path: "/",
        // The pages' props are typed to their own routes.
        Component: Page as ComponentType,
        HydrateFallback: () => null,
        loader: () => loaderData,
        action,
      },
    ]);
    // The admin page asks whether to offer "view as this member".
    render(
      <AbilityProvider value={createMongoAbility([])}>
        <Stub />
      </AbilityProvider>,
    );
    const nameInput = await screen.findByLabelText("Name");
    const form = within(nameInput.closest("form")!);
    return {
      nameInput,
      form,
      save: form.getByRole("button", { name: "Save" }),
    };
  }

  it("says it saved", async () => {
    const events = userEvent.setup();
    const { form, save } = await renderPage();

    await events.click(save);

    expect(await form.findByText("Saved!")).toBeInTheDocument();
  });

  it("shows a server error, then saves once it's corrected", async () => {
    const events = userEvent.setup();
    const { nameInput, form, save } = await renderPage();

    await events.clear(nameInput);
    await events.type(nameInput, "   ");
    await events.click(save);

    expect(await form.findByText("Name is required")).toBeInTheDocument();
    expect(form.queryByText("Saved!")).not.toBeInTheDocument();
    expect(nameInput).toHaveValue("   ");

    await events.type(nameInput, "Robert");
    await events.click(save);

    expect(await form.findByText("Saved!")).toBeInTheDocument();
    expect(form.queryByText("Name is required")).not.toBeInTheDocument();
  });
});
