// @vitest-environment happy-dom
import { describe, it, expect, afterEach } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import HomeMemberIntro from "~/components/home/HomeMemberIntro";

afterEach(() => {
  cleanup();
});

const mockUser = {
  id: "u1",
  name: "Alice",
  email: "alice@example.com",
  image: null,
  bio: null,
  roles: [],
  abilityRules: [],
  accountSetupCompletedAt: new Date("2024-01-01"),
};

describe("HomeMemberIntro", () => {
  it("greets the current user by name", () => {
    render(<HomeMemberIntro currentUser={mockUser} />);

    expect(screen.getByText("Welcome, Alice")).toBeInTheDocument();
  });
});
