import {
  vi,
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { readDbContext } from "~/lib/db-context";
import { loader, action } from "~/routes/admin/users";
import { userContext } from "~/lib/auth-context";
import {
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  stubDbTransactions,
  db,
} from "~/test/db";

vi.mock("react-router", () => ({
  createContext: () => ({}),
  Link: () => null,
}));

vi.mock("~/lib/auth-middleware", () => ({
  requireCanAllMiddleware: () => () => undefined,
}));

vi.mock("~/components/Button", () => ({ Button: () => null }));
vi.mock("~/components/ConfirmDialog", () => ({ ConfirmDialog: () => null }));

vi.mock("~/lib/auth-context", () => ({
  userContext: { _key: "user" },
}));

import { user, session, userRoles } from "~/lib/db/authSchema";
import { eq } from "drizzle-orm";

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

/** Build a minimal context that returns the given user id from userContext. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makeContext(userId: string): any {
  const store = new Map<unknown, unknown>([
    [readDbContext, db],
    [userContext, { id: userId }],
  ]);
  return { get: (key: unknown) => store.get(key as never) };
}

/** Build a POST Request with FormData fields. */
function makePostRequest(fields: Record<string, string | string[]>): Request {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    if (Array.isArray(value)) {
      value.forEach((v) => formData.append(key, v));
    } else {
      formData.set(key, value);
    }
  }
  return new Request("http://localhost/admin/users", {
    method: "POST",
    body: formData,
  });
}

/** Build a GET Request for the loader, with the given query string params. */
function makeGetRequest(params: Record<string, string> = {}): Request {
  const url = new URL("http://localhost/admin/users");
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  return new Request(url);
}

describe("admin/users loader", () => {
  it("returns users ordered by createdAt desc by default, plus the current user id", async () => {
    await db.insert(user).values([
      {
        id: "u1",
        name: "Alice",
        email: "alice@example.com",
        createdAt: new Date("2024-01-01"),
      },
      {
        id: "u2",
        name: "Bob",
        email: "bob@example.com",
        createdAt: new Date("2024-02-01"),
      },
    ]);

    const result = await loader({
      context: makeContext("u1"),
      request: makeGetRequest(),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    expect(result.currentUserId).toBe("u1");
    expect(result.users).toHaveLength(2);
    expect(result.users[0].name).toBe("Bob"); // newer first
    expect(result.users[1].name).toBe("Alice");
    expect(result.totalCount).toBe(2);
    expect(result.sort).toBe("createdAt");
    expect(result.dir).toBe("desc");
    expect(result.pageIndex).toBe(0);
    expect(result.pageSize).toBe(25);
  });

  it("returns an empty array when there are no users", async () => {
    const result = await loader({
      context: makeContext("u1"),
      request: makeGetRequest(),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    expect(result.users).toHaveLength(0);
    expect(result.totalCount).toBe(0);
  });

  it("sorts by an allow-listed column and direction", async () => {
    await db.insert(user).values([
      { id: "u1", name: "Charlie", email: "charlie@example.com" },
      { id: "u2", name: "Alice", email: "alice@example.com" },
      { id: "u3", name: "Bob", email: "bob@example.com" },
    ]);

    const asc = await loader({
      context: makeContext("u1"),
      request: makeGetRequest({ sort: "name", dir: "asc" }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    expect(asc.users.map((u) => u.name)).toEqual(["Alice", "Bob", "Charlie"]);
    expect(asc.sort).toBe("name");
    expect(asc.dir).toBe("asc");

    const desc = await loader({
      context: makeContext("u1"),
      request: makeGetRequest({ sort: "name", dir: "desc" }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    expect(desc.users.map((u) => u.name)).toEqual(["Charlie", "Bob", "Alice"]);
  });

  it("falls back to the default sort for an unrecognized ?sort= value", async () => {
    await db.insert(user).values([
      {
        id: "u1",
        name: "Alice",
        email: "alice@example.com",
        createdAt: new Date("2024-01-01"),
      },
      {
        id: "u2",
        name: "Bob",
        email: "bob@example.com",
        createdAt: new Date("2024-02-01"),
      },
    ]);

    // "roles" isn't in SORTABLE_COLUMNS (it's a join, not a plain column) —
    // guards against ever passing an unrecognized string through to a
    // dynamic `orderBy`.
    const result = await loader({
      context: makeContext("u1"),
      request: makeGetRequest({ sort: "roles" }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    expect(result.sort).toBe("createdAt");
    expect(result.users.map((u) => u.name)).toEqual(["Bob", "Alice"]);
  });

  it("paginates results and reports totalCount across all pages", async () => {
    await db.insert(user).values(
      Array.from({ length: 15 }, (_, i) => ({
        id: `u${i}`,
        name: `User ${String(i).padStart(2, "0")}`,
        email: `user${i}@example.com`,
        createdAt: new Date(2024, 0, i + 1),
      })),
    );

    const page0 = await loader({
      context: makeContext("u1"),
      request: makeGetRequest({ sort: "name", dir: "asc", pageSize: "10" }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    expect(page0.users.map((u) => u.name)).toEqual(
      Array.from(
        { length: 10 },
        (_, i) => `User ${String(i).padStart(2, "0")}`,
      ),
    );
    expect(page0.totalCount).toBe(15);
    expect(page0.pageIndex).toBe(0);
    expect(page0.pageSize).toBe(10);

    const page1 = await loader({
      context: makeContext("u1"),
      request: makeGetRequest({
        sort: "name",
        dir: "asc",
        pageSize: "10",
        page: "1",
      }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    expect(page1.users.map((u) => u.name)).toEqual(
      Array.from(
        { length: 5 },
        (_, i) => `User ${String(i + 10).padStart(2, "0")}`,
      ),
    );
  });

  it("clamps a page number past the end back to the last real page", async () => {
    await db.insert(user).values(
      Array.from({ length: 12 }, (_, i) => ({
        id: `u${i}`,
        name: `User ${i}`,
        email: `user${i}@example.com`,
      })),
    );

    const result = await loader({
      context: makeContext("u1"),
      request: makeGetRequest({ pageSize: "10", page: "50" }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    expect(result.pageIndex).toBe(1); // last page (0 and 1 exist for 12 rows / 10 per page)
    expect(result.users).toHaveLength(2);
  });

  it("ignores an unrecognized ?pageSize= and falls back to the default", async () => {
    await db
      .insert(user)
      .values({ id: "u1", name: "Alice", email: "alice@example.com" });

    const result = await loader({
      context: makeContext("u1"),
      request: makeGetRequest({ pageSize: "999999" }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    expect(result.pageSize).toBe(25);
  });
});

describe("admin/users loader — column filters", () => {
  it("filters by the name and email text columns independently", async () => {
    await db.insert(user).values([
      { id: "u1", name: "Alice Nguyen", email: "alice@example.com" },
      { id: "u2", name: "Bob Martinez", email: "nguyen-fan@example.com" },
    ]);

    const byName = await loader({
      context: makeContext("u1"),
      request: makeGetRequest({ f_name: "nguyen" }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    expect(byName.users.map((u) => u.id)).toEqual(["u1"]);
    expect(byName.columnFilters).toEqual([
      { id: "name", value: "nguyen" },
      { id: "status", value: "active" },
    ]);

    const byEmail = await loader({
      context: makeContext("u1"),
      request: makeGetRequest({ f_email: "nguyen" }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    expect(byEmail.users.map((u) => u.id)).toEqual(["u2"]);
  });

  it("filters by roles, matching any of the selected values", async () => {
    await db.insert(user).values([
      { id: "u1", name: "Alice", email: "alice@example.com" },
      { id: "u2", name: "Bob", email: "bob@example.com" },
      { id: "u3", name: "Carl", email: "carl@example.com" },
    ]);
    await db.insert(userRoles).values([
      { userId: "u1", role: "superadmin" },
      { userId: "u2", role: "showcase_request_admin" },
    ]);

    const result = await loader({
      context: makeContext("u1"),
      request: makeGetRequest({ f_roles: "superadmin,showcase_request_admin" }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    expect(result.users.map((u) => u.id).sort()).toEqual(["u1", "u2"]);
    expect(result.columnFilters).toEqual([
      { id: "roles", value: ["superadmin", "showcase_request_admin"] },
      { id: "status", value: "active" },
    ]);
  });

  it("ignores role values outside the known ROLES list", async () => {
    await db.insert(user).values({
      id: "u1",
      name: "Alice",
      email: "alice@example.com",
    });
    await db.insert(userRoles).values({ userId: "u1", role: "superadmin" });

    const result = await loader({
      context: makeContext("u1"),
      request: makeGetRequest({ f_roles: "not-a-real-role" }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    // The bogus role is dropped, leaving no roles filter at all — every user
    // matches rather than none.
    expect(result.users.map((u) => u.id)).toEqual(["u1"]);
    expect(result.columnFilters).toEqual([{ id: "status", value: "active" }]);
  });

  it("filters by status, treating a never-banned (null) account as active", async () => {
    await db.insert(user).values([
      { id: "u1", name: "Alice", email: "alice@example.com", banned: null },
      { id: "u2", name: "Bob", email: "bob@example.com", banned: false },
      { id: "u3", name: "Carl", email: "carl@example.com", banned: true },
    ]);

    const active = await loader({
      context: makeContext("u1"),
      request: makeGetRequest({ f_status: "active" }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    expect(active.users.map((u) => u.id).sort()).toEqual(["u1", "u2"]);

    const deactivated = await loader({
      context: makeContext("u1"),
      request: makeGetRequest({ f_status: "deactivated" }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    expect(deactivated.users.map((u) => u.id)).toEqual(["u3"]);

    const all = await loader({
      context: makeContext("u1"),
      request: makeGetRequest({ f_status: "all" }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    expect(all.users.map((u) => u.id).sort()).toEqual(["u1", "u2", "u3"]);
  });

  it("defaults to showing only active accounts when no status filter is set", async () => {
    await db.insert(user).values([
      { id: "u1", name: "Alice", email: "alice@example.com", banned: false },
      { id: "u2", name: "Bob", email: "bob@example.com", banned: true },
    ]);

    const result = await loader({
      context: makeContext("u1"),
      request: makeGetRequest(),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    expect(result.users.map((u) => u.id)).toEqual(["u1"]);
    expect(result.columnFilters).toEqual([{ id: "status", value: "active" }]);
  });

  it("falls back to the active default for an unrecognized ?f_status= value", async () => {
    await db.insert(user).values([
      { id: "u1", name: "Alice", email: "alice@example.com", banned: false },
      { id: "u2", name: "Bob", email: "bob@example.com", banned: true },
    ]);

    const result = await loader({
      context: makeContext("u1"),
      request: makeGetRequest({ f_status: "banished" }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    expect(result.users.map((u) => u.id)).toEqual(["u1"]);
    expect(result.columnFilters).toEqual([{ id: "status", value: "active" }]);
  });

  it("filters by email verification status", async () => {
    await db.insert(user).values([
      {
        id: "u1",
        name: "Alice",
        email: "alice@example.com",
        emailVerified: true,
      },
      {
        id: "u2",
        name: "Bob",
        email: "bob@example.com",
        emailVerified: false,
      },
    ]);

    const verified = await loader({
      context: makeContext("u1"),
      request: makeGetRequest({ f_emailVerified: "yes" }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    expect(verified.users.map((u) => u.id)).toEqual(["u1"]);

    const unverified = await loader({
      context: makeContext("u1"),
      request: makeGetRequest({ f_emailVerified: "no" }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    expect(unverified.users.map((u) => u.id)).toEqual(["u2"]);
  });

  it("filters createdAt by a date range, inclusive of both ends", async () => {
    await db.insert(user).values([
      {
        id: "u1",
        name: "Alice",
        email: "alice@example.com",
        createdAt: new Date("2024-01-01T12:00:00.000Z"),
      },
      {
        id: "u2",
        name: "Bob",
        email: "bob@example.com",
        createdAt: new Date("2024-02-15T12:00:00.000Z"),
      },
      {
        id: "u3",
        name: "Carl",
        email: "carl@example.com",
        createdAt: new Date("2024-03-01T12:00:00.000Z"),
      },
    ]);

    const result = await loader({
      context: makeContext("u1"),
      request: makeGetRequest({ f_createdAt: "2024-01-01..2024-02-15" }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    expect(result.users.map((u) => u.id).sort()).toEqual(["u1", "u2"]);
    expect(result.columnFilters).toEqual([
      { id: "status", value: "active" },
      { id: "createdAt", value: { from: "2024-01-01", to: "2024-02-15" } },
    ]);
  });

  it("supports an open-ended date range (only from, or only to)", async () => {
    await db.insert(user).values([
      {
        id: "u1",
        name: "Alice",
        email: "alice@example.com",
        createdAt: new Date("2024-01-01T12:00:00.000Z"),
      },
      {
        id: "u2",
        name: "Bob",
        email: "bob@example.com",
        createdAt: new Date("2024-03-01T12:00:00.000Z"),
      },
    ]);

    const fromOnly = await loader({
      context: makeContext("u1"),
      request: makeGetRequest({ f_createdAt: "2024-02-01.." }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    expect(fromOnly.users.map((u) => u.id)).toEqual(["u2"]);

    const toOnly = await loader({
      context: makeContext("u1"),
      request: makeGetRequest({ f_createdAt: "..2024-02-01" }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    expect(toOnly.users.map((u) => u.id)).toEqual(["u1"]);
  });
});

describe("admin/users action — bulkDeactivate", () => {
  it("bans the selected users, stores the given reason, and revokes their sessions", async () => {
    await db.insert(user).values([
      { id: "u2", name: "Bob", email: "bob@example.com" },
      { id: "u3", name: "Carl", email: "carl@example.com" },
    ]);
    await db.insert(session).values({
      id: "s1",
      token: "tok1",
      userId: "u2",
      expiresAt: new Date(Date.now() + 60_000),
    });

    const result = await action({
      context: makeContext("u1"),
      request: makePostRequest({
        _action: "bulkDeactivate",
        userIds: ["u2", "u3"],
        reason: "Confirmed credential-stuffing bot",
      }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    expect(result).toEqual({ ok: true, action: "bulkDeactivate", count: 2 });

    const updated = await db.query.user.findMany();
    expect(updated.find((u) => u.id === "u2")?.banned).toBe(true);
    expect(updated.find((u) => u.id === "u2")?.banReason).toBe(
      "Confirmed credential-stuffing bot",
    );
    expect(updated.find((u) => u.id === "u3")?.banned).toBe(true);

    const remainingSessions = await db.query.session.findMany({
      where: eq(session.userId, "u2"),
    });
    expect(remainingSessions).toHaveLength(0);
  });

  it("stores a null reason when none is given", async () => {
    await db
      .insert(user)
      .values({ id: "u2", name: "Bob", email: "bob@example.com" });

    await action({
      context: makeContext("u1"),
      request: makePostRequest({
        _action: "bulkDeactivate",
        userIds: ["u2"],
      }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    const updated = await db.query.user.findFirst({
      where: eq(user.id, "u2"),
    });
    expect(updated?.banReason).toBeNull();
  });

  it("never deactivates the acting admin's own account, even if submitted", async () => {
    await db.insert(user).values([
      { id: "u1", name: "Alice", email: "alice@example.com" },
      { id: "u2", name: "Bob", email: "bob@example.com" },
    ]);

    await action({
      context: makeContext("u1"),
      request: makePostRequest({
        _action: "bulkDeactivate",
        userIds: ["u1", "u2"],
      }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    const updated = await db.query.user.findMany();
    expect(updated.find((u) => u.id === "u1")?.banned).not.toBe(true);
    expect(updated.find((u) => u.id === "u2")?.banned).toBe(true);
  });

  it("throws 400 when nothing (or only self) is selected", async () => {
    await db
      .insert(user)
      .values({ id: "u1", name: "Alice", email: "alice@example.com" });

    await expect(
      action({
        context: makeContext("u1"),
        request: makePostRequest({ _action: "bulkDeactivate", userIds: [] }),
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      } as any),
    ).rejects.toMatchObject({ status: 400 });
  });
});

describe("admin/users action — bulkReactivate", () => {
  it("clears banned/banReason/banExpires for the selected users", async () => {
    await db.insert(user).values({
      id: "u2",
      name: "Bob",
      email: "bob@example.com",
      banned: true,
      banReason: "Suspected bot signup",
    });

    const result = await action({
      context: makeContext("u1"),
      request: makePostRequest({
        _action: "bulkReactivate",
        userIds: ["u2"],
      }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    expect(result).toEqual({ ok: true, action: "bulkReactivate", count: 1 });

    const updated = await db.query.user.findFirst({
      where: eq(user.id, "u2"),
    });
    expect(updated?.banned).toBe(false);
    expect(updated?.banReason).toBeNull();
  });
});

describe("admin/users action — bulkDelete", () => {
  it("deletes the selected users", async () => {
    await db.insert(user).values([
      { id: "u2", name: "Bob", email: "bob@example.com" },
      { id: "u3", name: "Carl", email: "carl@example.com" },
    ]);

    const result = await action({
      context: makeContext("u1"),
      request: makePostRequest({
        _action: "bulkDelete",
        userIds: ["u2", "u3"],
      }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    expect(result).toEqual({
      ok: true,
      action: "bulkDelete",
      deleted: 2,
      failed: 0,
    });

    const remaining = await db.query.user.findMany();
    expect(remaining).toHaveLength(0);
  });
});

describe("admin/users action — unknown _action", () => {
  it("throws a 400 response", async () => {
    await db
      .insert(user)
      .values({ id: "u2", name: "Bob", email: "bob@example.com" });

    await expect(
      action({
        context: makeContext("u1"),
        request: makePostRequest({
          _action: "notARealAction",
          userIds: ["u2"],
        }),
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      } as any),
    ).rejects.toMatchObject({ status: 400 });
  });
});
