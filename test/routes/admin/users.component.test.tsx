// @vitest-environment happy-dom
import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRoutesStub } from "react-router";
import AdminUsers from "~/routes/admin/users";
import {
  getColumnFilterListParam,
  getColumnFilterParam,
  getColumnFilterRangeParam,
} from "~/components/ui/DataTable/columnFilterParams";
import { setupDb, teardownDb, resetDb, rollbackDb } from "~/test/db";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

// ── fixtures ─────────────────────────────────────────────────────────────────

type Row = {
  id: string;
  name: string;
  email: string;
  roles: string[];
  banned: boolean | null;
  emailVerified: boolean;
  createdAt: Date;
};

function makeUser(overrides: Partial<Row> & { id: string }): Row {
  return {
    name: "Alice",
    email: "alice@example.com",
    roles: [],
    banned: false,
    emailVerified: false,
    createdAt: new Date("2024-01-01"),
    ...overrides,
  };
}

// ── helpers ───────────────────────────────────────────────────────────────────

/**
 * A stand-in for the route's real loader (which queries Postgres — see
 * `users.test.ts` for that) that does the same sort/filter/page-slice job
 * against a plain in-memory array, so these tests can drive the real
 * `createRoutesStub` router (real URL navigation on sort/filter/page
 * interactions) without a database.
 */
function fakeLoader(allUsers: Row[], currentUserId: string) {
  return ({ request }: { request: Request }) => {
    const url = new URL(request.url);
    const sort = url.searchParams.get("sort") ?? "createdAt";
    const dir = url.searchParams.get("dir") === "asc" ? "asc" : "desc";
    const pageSize = Number(url.searchParams.get("pageSize")) || 25;
    const requestedPageIndex = Number(url.searchParams.get("page")) || 0;

    let filtered = allUsers;

    const nameFilter = getColumnFilterParam(url, "name");
    const emailFilter = getColumnFilterParam(url, "email");
    const rolesFilter = getColumnFilterListParam(url, "roles");
    // "active" is the default, same as the real loader — see
    // STATUS_FILTER_VALUES in app/routes/admin/users.tsx.
    const statusFilterRaw = getColumnFilterParam(url, "status");
    const statusFilter =
      statusFilterRaw === "deactivated" || statusFilterRaw === "all"
        ? statusFilterRaw
        : "active";
    const emailVerifiedFilter = getColumnFilterParam(url, "emailVerified");
    const createdAtFilter = getColumnFilterRangeParam(url, "createdAt");

    if (nameFilter) {
      filtered = filtered.filter((u) =>
        u.name.toLowerCase().includes(nameFilter.toLowerCase()),
      );
    }
    if (emailFilter) {
      filtered = filtered.filter((u) =>
        u.email.toLowerCase().includes(emailFilter.toLowerCase()),
      );
    }
    if (rolesFilter?.length) {
      filtered = filtered.filter((u) =>
        u.roles.some((role) => rolesFilter.includes(role)),
      );
    }
    if (statusFilter !== "all") {
      filtered = filtered.filter(
        (u) => (statusFilter === "deactivated") === !!u.banned,
      );
    }
    if (emailVerifiedFilter) {
      filtered = filtered.filter(
        (u) => (emailVerifiedFilter === "yes") === u.emailVerified,
      );
    }
    if (createdAtFilter?.from) {
      const from = new Date(`${createdAtFilter.from}T00:00:00.000Z`);
      filtered = filtered.filter((u) => u.createdAt >= from);
    }
    if (createdAtFilter?.to) {
      const to = new Date(`${createdAtFilter.to}T23:59:59.999Z`);
      filtered = filtered.filter((u) => u.createdAt <= to);
    }

    const maybeColumnFilters: ({ id: string; value: unknown } | undefined)[] = [
      nameFilter ? { id: "name", value: nameFilter } : undefined,
      emailFilter ? { id: "email", value: emailFilter } : undefined,
      rolesFilter?.length ? { id: "roles", value: rolesFilter } : undefined,
      { id: "status", value: statusFilter },
      emailVerifiedFilter
        ? { id: "emailVerified", value: emailVerifiedFilter }
        : undefined,
      createdAtFilter ? { id: "createdAt", value: createdAtFilter } : undefined,
    ];
    const columnFilters = maybeColumnFilters.filter(
      (f): f is { id: string; value: unknown } => f !== undefined,
    );

    const accessors: Record<string, (u: Row) => string | number> = {
      name: (u) => u.name,
      email: (u) => u.email,
      status: (u) => (u.banned ? 1 : 0),
      emailVerified: (u) => (u.emailVerified ? 1 : 0),
      createdAt: (u) => u.createdAt.getTime(),
    };
    const accessor = accessors[sort] ?? accessors.createdAt;
    const sorted = [...filtered].sort((a, b) => {
      const cmp =
        accessor(a) < accessor(b) ? -1 : accessor(a) > accessor(b) ? 1 : 0;
      return dir === "asc" ? cmp : -cmp;
    });

    const totalCount = sorted.length;
    const pageCount = Math.max(1, Math.ceil(totalCount / pageSize));
    const pageIndex = Math.min(Math.max(0, requestedPageIndex), pageCount - 1);

    return {
      users: sorted.slice(pageIndex * pageSize, (pageIndex + 1) * pageSize),
      currentUserId,
      totalCount,
      sort,
      dir,
      columnFilters,
      pageIndex,
      pageSize,
    };
  };
}

/** The filter row is hidden until the "Filters" toggle button is opened. */
async function openFilters(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: /^Filters/ }));
}

function renderUsers(
  users: Row[],
  currentUserId = "current-admin",
  onAction?: (formData: FormData) => void,
) {
  const Stub = createRoutesStub([
    {
      path: "/admin",
      Component: AdminUsers,
      HydrateFallback: () => null,
      loader: fakeLoader(users, currentUserId),
      action: async ({ request }) => {
        onAction?.(await request.formData());
        return { ok: true, action: "bulkDeactivate", count: 0 };
      },
    },
  ]);
  render(<Stub initialEntries={["/admin"]} />);
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe("AdminUsers component", () => {
  it("renders each user's name and email", async () => {
    renderUsers([
      makeUser({ id: "u1", name: "Alice", email: "alice@example.com" }),
      makeUser({ id: "u2", name: "Bob", email: "bob@example.com" }),
    ]);

    expect(await screen.findByText("Alice")).toBeInTheDocument();
    expect(screen.getByText("alice@example.com")).toBeInTheDocument();
    expect(screen.getByText("Bob")).toBeInTheDocument();
    expect(screen.getByText("bob@example.com")).toBeInTheDocument();
  });

  it("displays roles joined by comma", async () => {
    renderUsers([
      makeUser({
        id: "u1",
        roles: ["superadmin", "showcase_request_admin"],
      }),
    ]);

    expect(
      await screen.findByText("superadmin, showcase_request_admin"),
    ).toBeInTheDocument();
  });

  it("shows an em dash when a user has no roles", async () => {
    renderUsers([makeUser({ id: "u1" })]);

    await screen.findByText("Alice");
    expect(screen.getByText("—")).toBeInTheDocument();
  });

  it("renders an Edit link for each user pointing to their detail page", async () => {
    // The route's loader defaults to createdAt desc; the fake loader mirrors
    // that, so order fixtures the same way.
    renderUsers([
      makeUser({ id: "u2", name: "Bob", createdAt: new Date("2024-02-01") }),
      makeUser({
        id: "u1",
        name: "Alice",
        createdAt: new Date("2024-01-01"),
      }),
    ]);

    const links = await screen.findAllByRole("link", { name: "Edit" });
    expect(links).toHaveLength(2);
    expect(links[0]).toHaveAttribute("href", "/admin/users/u2");
    expect(links[1]).toHaveAttribute("href", "/admin/users/u1");
  });

  it("renders no Edit links when the user list is empty", async () => {
    renderUsers([]);
    expect(await screen.findByText("Users")).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Edit" }),
    ).not.toBeInTheDocument();
  });

  it("shows Active or Deactivated status per user once status is set to show all", async () => {
    const user = userEvent.setup();
    renderUsers([
      makeUser({ id: "u1", name: "Alice", banned: false }),
      makeUser({ id: "u2", name: "Bob", banned: true }),
    ]);

    await screen.findByText("Alice");
    await openFilters(user);
    await user.selectOptions(
      screen.getByRole("combobox", { name: "Filter status" }),
      "All",
    );

    await screen.findByText("Bob");
    // `getByText` alone would also match the status filter's "Active"
    // <option>, so scope to the table cell.
    expect(screen.getByRole("cell", { name: "Active" })).toBeInTheDocument();
    expect(
      screen.getByRole("cell", { name: "Deactivated" }),
    ).toBeInTheDocument();
  });

  it("does not render a select checkbox for the acting admin's own row", async () => {
    renderUsers(
      [
        makeUser({ id: "current-admin", name: "Alice" }),
        makeUser({ id: "u2", name: "Bob" }),
      ],
      "current-admin",
    );

    await screen.findByText("Alice");
    expect(
      screen.queryByRole("checkbox", { name: "Select Alice" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("checkbox", { name: "Select Bob" }),
    ).toBeInTheDocument();
  });

  it("shows a bulk action bar once a user is selected", async () => {
    const user = userEvent.setup();
    renderUsers([
      makeUser({ id: "current-admin", name: "Alice" }),
      makeUser({ id: "u2", name: "Bob" }),
    ]);

    await screen.findByText("Bob");
    expect(screen.queryByText(/selected/)).not.toBeInTheDocument();

    await user.click(screen.getByRole("checkbox", { name: "Select Bob" }));

    expect(await screen.findByText("1 selected")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Deactivate" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Reactivate" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete" })).toBeInTheDocument();
  });

  it("prompts for a reason and submits the admin's edited text", async () => {
    const user = userEvent.setup();
    let submitted: FormData | undefined;
    renderUsers(
      [
        makeUser({ id: "current-admin", name: "Alice" }),
        makeUser({ id: "u2", name: "Bob" }),
      ],
      "current-admin",
      (formData) => {
        submitted = formData;
      },
    );

    await screen.findByText("Bob");
    await user.click(screen.getByRole("checkbox", { name: "Select Bob" }));
    await user.click(screen.getByRole("button", { name: "Deactivate" }));

    const dialog = await screen.findByRole("dialog");
    const reasonField = within(dialog).getByLabelText("Reason");
    expect(reasonField).toHaveValue("Suspected bot signup");

    await user.clear(reasonField);
    await user.type(reasonField, "Confirmed credential-stuffing bot");
    await user.click(
      within(dialog).getByRole("button", { name: "Deactivate" }),
    );

    expect(submitted?.get("reason")).toBe("Confirmed credential-stuffing bot");
    expect(submitted?.get("_action")).toBe("bulkDeactivate");
    expect(submitted?.getAll("userIds")).toEqual(["u2"]);
  });

  it("sorts by name when the Name column header is clicked", async () => {
    const user = userEvent.setup();
    renderUsers([
      makeUser({ id: "u1", name: "Charlie" }),
      makeUser({ id: "u2", name: "Alice" }),
      makeUser({ id: "u3", name: "Bob" }),
    ]);

    await screen.findByText("Charlie");
    const namesInDomOrder = () =>
      screen
        .getAllByRole("cell")
        .map((cell) => cell.textContent)
        .filter((text): text is string =>
          ["Alice", "Bob", "Charlie"].includes(text ?? ""),
        );

    await user.click(screen.getByRole("button", { name: "Sort by Name" }));
    await waitFor(() =>
      expect(namesInDomOrder()).toEqual(["Alice", "Bob", "Charlie"]),
    );

    // Clicking again reverses to descending.
    await user.click(screen.getByRole("button", { name: "Sort by Name" }));
    await waitFor(() =>
      expect(namesInDomOrder()).toEqual(["Charlie", "Bob", "Alice"]),
    );
  });

  it("paginates: shows only a page's worth of rows and navigates with Next/Previous", async () => {
    const user = userEvent.setup();
    const users = Array.from({ length: 30 }, (_, i) =>
      makeUser({
        id: `u${i}`,
        name: `User ${String(i).padStart(2, "0")}`,
        createdAt: new Date(2024, 0, i + 1),
      }),
    );
    renderUsers(users, "nobody-selected");

    await screen.findByText("User 29"); // most recent, page 1 (desc default)
    expect(screen.getByText("1–25 of 30")).toBeInTheDocument();
    expect(screen.queryByText("User 04")).not.toBeInTheDocument(); // on page 2
    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Next" }));

    await waitFor(() =>
      expect(screen.getByText("26–30 of 30")).toBeInTheDocument(),
    );
    expect(screen.getByText("User 04")).toBeInTheDocument();
    expect(screen.queryByText("User 29")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Previous" }));
    await waitFor(() =>
      expect(screen.getByText("1–25 of 30")).toBeInTheDocument(),
    );
  });

  it("hides the column filter row until the Filters button is toggled open", async () => {
    const user = userEvent.setup();
    renderUsers([makeUser({ id: "u1", name: "Alice" })]);

    await screen.findByText("Alice");
    expect(
      screen.queryByPlaceholderText("Filter name…"),
    ).not.toBeInTheDocument();

    await openFilters(user);
    expect(screen.getByPlaceholderText("Filter name…")).toBeInTheDocument();

    await openFilters(user);
    expect(
      screen.queryByPlaceholderText("Filter name…"),
    ).not.toBeInTheDocument();
  });

  it("filters by the Name column's text filter", async () => {
    const user = userEvent.setup();
    renderUsers([
      makeUser({ id: "u1", name: "Alice Nguyen" }),
      makeUser({ id: "u2", name: "Bob Martinez" }),
    ]);

    await screen.findByText("Alice Nguyen");
    await openFilters(user);
    await user.type(screen.getByPlaceholderText("Filter name…"), "nguyen");

    await waitFor(() =>
      expect(screen.queryByText("Bob Martinez")).not.toBeInTheDocument(),
    );
    expect(screen.getByText("Alice Nguyen")).toBeInTheDocument();
  });

  it("defaults to showing only active accounts, hiding deactivated ones", async () => {
    renderUsers([
      makeUser({ id: "u1", name: "Alice", banned: false }),
      makeUser({ id: "u2", name: "Bob", banned: true }),
    ]);

    await screen.findByText("Alice");
    expect(screen.queryByText("Bob")).not.toBeInTheDocument();
  });

  it("filters by the Status column's select filter", async () => {
    const user = userEvent.setup();
    renderUsers([
      makeUser({ id: "u1", name: "Alice", banned: false }),
      makeUser({ id: "u2", name: "Bob", banned: true }),
    ]);

    await screen.findByText("Alice");
    expect(screen.queryByText("Bob")).not.toBeInTheDocument(); // deactivated, hidden by default
    await openFilters(user);

    await user.selectOptions(
      screen.getByRole("combobox", { name: "Filter status" }),
      "Deactivated",
    );

    await waitFor(() =>
      expect(screen.queryByText("Alice")).not.toBeInTheDocument(),
    );
    expect(screen.getByText("Bob")).toBeInTheDocument();

    await user.selectOptions(
      screen.getByRole("combobox", { name: "Filter status" }),
      "All",
    );

    await waitFor(() => expect(screen.getByText("Alice")).toBeInTheDocument());
    expect(screen.getByText("Bob")).toBeInTheDocument();
  });

  it("filters by the Roles column's combobox filter", async () => {
    const user = userEvent.setup();
    renderUsers([
      makeUser({ id: "u1", name: "Alice", roles: ["superadmin"] }),
      makeUser({
        id: "u2",
        name: "Bob",
        roles: ["showcase_request_admin"],
      }),
      makeUser({ id: "u3", name: "Carl", roles: [] }),
    ]);

    await screen.findByText("Alice");
    await openFilters(user);

    await user.click(screen.getByRole("button", { name: "Filter roles" }));
    await user.click(screen.getByRole("checkbox", { name: "superadmin" }));

    await waitFor(() =>
      expect(screen.queryByText("Bob")).not.toBeInTheDocument(),
    );
    expect(screen.getByText("Alice")).toBeInTheDocument();
    expect(screen.queryByText("Carl")).not.toBeInTheDocument();
    // The trigger's own label summarizes the single selected role.
    expect(
      screen.getByRole("button", { name: "Filter roles" }),
    ).toHaveTextContent("superadmin");
  });

  it("filters by the Joined column's date range filter", async () => {
    const user = userEvent.setup();
    renderUsers([
      makeUser({ id: "u1", name: "Alice", createdAt: new Date("2024-01-05") }),
      makeUser({ id: "u2", name: "Bob", createdAt: new Date("2024-06-20") }),
    ]);

    await screen.findByText("Alice");
    await openFilters(user);

    await user.click(screen.getByRole("button", { name: "Filter by date" }));
    await user.type(screen.getByLabelText("From"), "2024-02-01");

    await waitFor(() =>
      expect(screen.queryByText("Alice")).not.toBeInTheDocument(),
    );
    expect(screen.getByText("Bob")).toBeInTheDocument();
  });

  it("changes how many rows are shown per page", async () => {
    const user = userEvent.setup();
    const users = Array.from({ length: 30 }, (_, i) =>
      makeUser({
        id: `u${i}`,
        name: `User ${i}`,
        createdAt: new Date(2024, 0, i + 1),
      }),
    );
    renderUsers(users, "nobody-selected");

    await screen.findByText("1–25 of 30");

    await user.selectOptions(
      screen.getByRole("combobox", { name: "Rows per page" }),
      "10",
    );

    await waitFor(() =>
      expect(screen.getByText("1–10 of 30")).toBeInTheDocument(),
    );
  });
});
