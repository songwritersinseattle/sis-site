// @vitest-environment happy-dom
import { describe, it, expect, afterEach } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import CompleteProfilePrompt from "~/components/profile/CompleteProfilePrompt";
import type { CurrentUserResponseData } from "~/lib/api-types/current-user";
import { z } from "zod";

afterEach(() => {
  cleanup();
});

const baseUser: z.infer<typeof CurrentUserResponseData> = {
  id: "u1",
  name: "Alice",
  email: "alice@example.com",
  image: "https://example.com/photo.jpg",
  bio: "I write songs.",
  roles: [],
  abilityRules: [],
  accountSetupCompletedAt: new Date("2024-01-01"),
};

function renderPrompt(currentUser: z.infer<typeof CurrentUserResponseData>) {
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () => <CompleteProfilePrompt currentUser={currentUser} />,
      HydrateFallback: () => null,
    },
  ]);
  return render(<Stub initialEntries={["/"]} />);
}

describe("CompleteProfilePrompt", () => {
  it("renders nothing when the user has both a bio and a photo", () => {
    renderPrompt(baseUser);

    expect(screen.queryByText("Complete your profile")).not.toBeInTheDocument();
  });

  it("prompts for a bio when only the bio is missing", () => {
    renderPrompt({ ...baseUser, bio: null });

    expect(screen.getByText("Complete your profile")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Add a short bio so you can be part of showcases and other performance opportunities.",
      ),
    ).toBeInTheDocument();
  });

  it("prompts for a photo when only the photo is missing", () => {
    renderPrompt({ ...baseUser, image: null });

    expect(
      screen.getByText(
        "Add a photo so you can be part of showcases and other performance opportunities.",
      ),
    ).toBeInTheDocument();
  });

  it("prompts for both when the user has neither a bio nor a photo", () => {
    renderPrompt({ ...baseUser, bio: null, image: null });

    expect(
      screen.getByText(
        "Add a photo and a short bio so you can be part of showcases and other performance opportunities.",
      ),
    ).toBeInTheDocument();
  });
});
