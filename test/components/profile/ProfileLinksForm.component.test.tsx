// @vitest-environment happy-dom
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRoutesStub } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { ProfileLinksForm } from "~/components/profile/ProfileLinksForm";
import type { ProfileLink } from "~/lib/profileLinks";

function renderForm(links: ProfileLink[] = []) {
  const submitted = vi.fn<(links: unknown) => void>();
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () => <ProfileLinksForm links={links} />,
      action: async ({ request }) => {
        submitted(JSON.parse(String((await request.formData()).get("links"))));
        return { error: "Link 1: nope" };
      },
    },
  ]);
  render(<Stub />);
  return submitted;
}

describe("ProfileLinksForm", () => {
  it("adds a link, names the site from the pasted address and submits it", async () => {
    const user = userEvent.setup();
    const submitted = renderForm();

    await user.click(screen.getByRole("button", { name: "Add a link" }));
    await user.click(screen.getByLabelText("Web address"));
    await user.paste("https://me.bandcamp.com");

    expect(screen.getByText("Bandcamp")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Save links" }));
    await waitFor(() =>
      expect(submitted).toHaveBeenCalledWith([
        { url: "https://me.bandcamp.com", label: "" },
      ]),
    );
    // A rejected save shows why and keeps what was typed.
    expect(await screen.findByRole("alert")).toHaveTextContent("Link 1: nope");
    expect(screen.getByLabelText("Web address")).toHaveValue(
      "https://me.bandcamp.com",
    );
  });

  it("removes a link", async () => {
    const user = userEvent.setup();
    const submitted = renderForm([
      { url: "https://a.example.com", label: null },
      { url: "https://b.example.com", label: "B" },
    ]);

    await user.click(screen.getByRole("button", { name: "Remove link 1" }));
    await user.click(screen.getByRole("button", { name: "Save links" }));

    await waitFor(() =>
      expect(submitted).toHaveBeenCalledWith([
        { url: "https://b.example.com", label: "B" },
      ]),
    );
  });
});
