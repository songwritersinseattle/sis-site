// @vitest-environment happy-dom
import { vi, describe, it, expect, afterEach } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import AccessTab from "~/routes/events/manage/access";

vi.mock("~/lib/db", () => ({ db: {} }));

afterEach(cleanup);

const baseLoaderData = {
  hosts: [] as {
    userId: string;
    name: string;
    email: string;
    image: string | null;
    bio: string | null;
  }[],
  currentUserId: "admin1",
  canManageGrants: false,
  grantRows: [],
  hostReviewDefault: "allowed" as "allowed" | "restricted",
};

function renderPage(overrides: Partial<typeof baseLoaderData> = {}) {
  const loaderData = { ...baseLoaderData, ...overrides };
  const Stub = createRoutesStub([
    {
      path: "/events/:eventId/manage/access",
      Component: AccessTab,
      HydrateFallback: () => null,
      loader: () => loaderData,
    },
  ]);
  render(<Stub initialEntries={["/events/1/manage/access"]} />);
}

describe("events/manage/access", () => {
  it("lists current hosts and lets a co-host be removed", async () => {
    renderPage({
      hosts: [
        {
          userId: "admin1",
          name: "You",
          email: "you@example.com",
          image: null,
          bio: null,
        },
        {
          userId: "u2",
          name: "Co Host",
          email: "cohost@example.com",
          image: null,
          bio: null,
        },
      ],
    });

    await screen.findByText(/Co Host/);
    expect(screen.getByText(/you@example.com/)).toBeInTheDocument();
    // The current user's own row shouldn't offer a remove button; the
    // co-host's should.
    expect(screen.getAllByText("Remove")).toHaveLength(1);
  });

  it("hides the Permissions table when canManageGrants is false", async () => {
    renderPage({ canManageGrants: false });

    await screen.findByText("Hosts");
    expect(screen.queryByText("Permissions")).not.toBeInTheDocument();
  });

  it("shows the Permissions table when canManageGrants is true", async () => {
    renderPage({ canManageGrants: true });

    expect(await screen.findByText("Permissions")).toBeInTheDocument();
  });
});
