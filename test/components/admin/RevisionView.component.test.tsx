// @vitest-environment happy-dom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRoutesStub } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { RevisionDiff } from "~/components/admin/RevisionDiff";
import { RevisionHistory } from "~/components/admin/RevisionHistory";
import { RevisionView } from "~/components/admin/RevisionView";

type ViewData = Parameters<typeof RevisionView>[0]["data"];

const viewData: ViewData = {
  adminPath: "/admin/cms/posts",
  record: { id: 4, title: "Hello" },
  revision: {
    id: 9,
    title: "Hello",
    createdAt: new Date("2026-02-01T20:00:00Z"),
    authorName: "Char Seawell",
  },
  compare: "previous",
  isFirst: false,
  isCurrent: false,
  titleChange: { before: "Hi", after: "Hello" },
  bodyChanged: true,
  rows: [
    { kind: "gap", count: 5 },
    { kind: "removed", text: "old line" },
    { kind: "added", text: "new line" },
    { kind: "same", text: "kept" },
  ],
};

function renderView(
  data: Partial<ViewData> = {},
  restore = vi.fn<(values: Record<string, unknown>) => void>(),
) {
  const Stub = createRoutesStub([
    {
      path: "/admin/cms/posts/4/history/9",
      Component: () => (
        <RevisionView noun="post" data={{ ...viewData, ...data }} />
      ),
      action: async ({ request }) => {
        restore(Object.fromEntries(await request.formData()));
        return null;
      },
    },
  ]);
  render(<Stub initialEntries={["/admin/cms/posts/4/history/9"]} />);
  return restore;
}

describe("RevisionDiff", () => {
  it("marks removed and added lines in words as well as colour, and notes the gap", () => {
    render(<RevisionDiff rows={viewData.rows} />);

    const diff = screen.getByRole("region", { name: "Changes to the body" });
    expect(within(diff).getByText("5 unchanged lines")).toBeTruthy();
    expect(
      within(diff).getByText("Removed:").parentElement?.textContent,
    ).toContain("old line");
    expect(
      within(diff).getByText("Added:").parentElement?.textContent,
    ).toContain("new line");
  });
});

describe("RevisionView", () => {
  it("shows who saved it, the title change and the comparison", async () => {
    renderView();

    expect(await screen.findByText(/Saved by Char Seawell/)).toBeTruthy();
    expect(screen.getByText("Hi")).toBeTruthy();
    expect(screen.getByText("What this save changed").tagName).toBe("STRONG");
    expect(
      screen
        .getByRole("link", { name: "What restoring it would change" })
        .getAttribute("href"),
    ).toBe("/admin/cms/posts/4/history/9?compare=current");
  });

  it("restores through a confirmation", async () => {
    const restore = renderView();
    const user = userEvent.setup();

    await user.click(
      await screen.findByRole("button", { name: "Restore this version" }),
    );
    expect(await screen.findByText(/saved as a new version/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Restore" }));

    await vi.waitFor(() =>
      expect(restore).toHaveBeenCalledWith({ _action: "restoreRevision" }),
    );
  });

  it("has no restore button on the current version, and says so", async () => {
    renderView({
      isCurrent: true,
      titleChange: null,
      bodyChanged: false,
      rows: [],
      compare: "current",
    });

    expect(await screen.findByText(/This is the current version/)).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Restore this version" }),
    ).toBeNull();
    expect(screen.getByText("The body is the same as it is now.")).toBeTruthy();
  });

  it("calls the first version what it has, not what it changed", async () => {
    renderView({ isFirst: true });

    expect(await screen.findByText("What this version has")).toBeTruthy();
  });
});

describe("RevisionHistory", () => {
  it("lists versions newest first with who saved them, marking the current one", async () => {
    const Stub = createRoutesStub([
      {
        path: "/",
        Component: () => (
          <RevisionHistory
            noun="page"
            data={{
              adminPath: "/admin/cms/pages",
              record: { id: 2, title: "About" },
              revisions: [
                {
                  id: 5,
                  title: "About",
                  createdAt: new Date("2026-02-01T20:00:00Z"),
                  authorName: "Char",
                  isCurrent: true,
                },
                {
                  id: 3,
                  title: "About us",
                  createdAt: new Date("2026-01-01T20:00:00Z"),
                  authorName: null,
                  isCurrent: false,
                },
              ],
            }}
          />
        ),
      },
    ]);
    render(<Stub initialEntries={["/"]} />);

    const rows = await screen.findAllByRole("row");
    expect(rows).toHaveLength(3);
    expect(within(rows[1]).getByText("Current")).toBeTruthy();
    expect(within(rows[1]).getByRole("link").getAttribute("href")).toBe(
      "/admin/cms/pages/2/history/5",
    );
    expect(within(rows[2]).getByText(/Not recorded/)).toBeTruthy();
    expect(within(rows[2]).queryByText("Current")).toBeNull();
  });
});
