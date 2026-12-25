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
import { loader, action } from "~/routes/admin/user-detail";
import { userContext } from "~/lib/auth-context";
import {
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  stubDbTransactions,
  db,
} from "~/test/db";

// ── module mocks ──────────────────────────────────────────────────────────────

vi.mock("react-router", () => ({
  createContext: () => ({}),
  redirect: (url: string) =>
    new Response(null, { status: 302, headers: { Location: url } }),
  Form: () => null,
  Link: () => null,
  useFetcher: () => ({ Form: () => null, state: "idle", data: undefined }),
}));

vi.mock("~/components/Button", () => ({ Button: () => null }));
vi.mock("~/components/ConfirmDialog", () => ({ ConfirmDialog: () => null }));

// ── imports that need mocks to be registered first ────────────────────────────

import {
  user as userTable,
  userRoles as userRolesTable,
  session as sessionTable,
} from "~/lib/db/authSchema";
import { eq } from "drizzle-orm";

// ── test database lifecycle ───────────────────────────────────────────────────

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

// ── helpers ───────────────────────────────────────────────────────────────────

/** Build a minimal context that returns the given user id from userContext. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makeContext(userId: string): any {
  const store = new Map<unknown, unknown>([
    [readDbContext, db],
    [userContext, { id: userId }],
  ]);
  return { get: (key: unknown) => store.get(key as never) };
}

/** Build loader/action args cast to `any` to avoid supplying unused fields. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makeArgs(opts: {
  currentUserId: string;
  targetUserId: string;
  request?: Request;
}): any {
  return {
    context: makeContext(opts.currentUserId),
    params: { userId: opts.targetUserId },
    request: opts.request ?? new Request("http://localhost/"),
  };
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
  return new Request("http://localhost/admin/users/u2", {
    method: "POST",
    body: formData,
  });
}

// ── loader ────────────────────────────────────────────────────────────────────

describe("user-detail loader", () => {
  it("returns the target user and current user id", async () => {
    await db.insert(userTable).values({
      id: "u2",
      name: "Bob",
      email: "bob@example.com",
    });

    const result = await loader(
      makeArgs({ currentUserId: "u1", targetUserId: "u2" }),
    );

    expect(result.user.name).toBe("Bob");
    expect(result.user.email).toBe("bob@example.com");
    expect(result.currentUserId).toBe("u1");
    expect(result.enabledNotificationTypes).toEqual([
      "hostRsvp",
      "hostCancellation",
      "hostWaitlistPromotion",
      "hostApplicationSubmitted",
      "hostApplicationDecided",
      "hostApplicationWithdrawn",
      "hostComment",
      "eventComment",
      "commentReply",
      "newMessage",
      "classifiedAdExpiring",
      "commentReported",
      "messageReported",
      "classifiedAdReported",
    ]);
  });

  it("throws a 404 response when the user is not found", async () => {
    await expect(
      loader(makeArgs({ currentUserId: "u1", targetUserId: "u999" })),
    ).rejects.toMatchObject({ status: 404 });
  });
});

// ── action: updateProfile ─────────────────────────────────────────────────────

describe("user-detail action — updateProfile", () => {
  it("lets an admin update another user's name and bio, ignoring a submitted image URL", async () => {
    await db
      .insert(userTable)
      .values({ id: "u2", name: "Bob", email: "bob@example.com" });

    const result = await action(
      makeArgs({
        currentUserId: "u1",
        targetUserId: "u2",
        request: makePostRequest({
          _action: "updateProfile",
          name: "Bob Updated",
          bio: "Plays the banjo.",
          image: "https://example.com/bob.jpg",
          profileVisibility: "public",
        }),
      }),
    );

    expect(result).toEqual({ ok: true });

    const updated = await db.query.user.findFirst({
      where: eq(userTable.id, "u2"),
    });
    expect(updated?.name).toBe("Bob Updated");
    expect(updated?.bio).toBe("Plays the banjo.");
    expect(updated?.image).toBeNull();
    expect(updated?.profileVisibility).toBe("public");
  });

  it("returns a form error when name is blank", async () => {
    await db
      .insert(userTable)
      .values({ id: "u2", name: "Bob", email: "bob@example.com" });

    const result = await action(
      makeArgs({
        currentUserId: "u1",
        targetUserId: "u2",
        request: makePostRequest({
          _action: "updateProfile",
          name: "",
          bio: "",
        }),
      }),
    );

    expect(result).toHaveProperty("profileFormState");

    const unchanged = await db.query.user.findFirst({
      where: eq(userTable.id, "u2"),
    });
    expect(unchanged?.name).toBe("Bob");
  });
});

// ── action: updateNotificationPreferences ────────────────────────────────────

describe("user-detail action — updateNotificationPreferences", () => {
  it("lets an admin disable a notification type on another user's account", async () => {
    await db
      .insert(userTable)
      .values({ id: "u2", name: "Bob", email: "bob@example.com" });

    const result = await action(
      makeArgs({
        currentUserId: "u1",
        targetUserId: "u2",
        request: makePostRequest({
          _action: "updateNotificationPreferences",
        }),
      }),
    );

    expect(result).toEqual({ ok: true });

    const updated = await loader(
      makeArgs({ currentUserId: "u1", targetUserId: "u2" }),
    );
    expect(updated.enabledNotificationTypes).toEqual([]);
  });

  it("re-enables a notification type included in the submission", async () => {
    await db
      .insert(userTable)
      .values({ id: "u2", name: "Bob", email: "bob@example.com" });

    await action(
      makeArgs({
        currentUserId: "u1",
        targetUserId: "u2",
        request: makePostRequest({
          _action: "updateNotificationPreferences",
        }),
      }),
    );

    const result = await action(
      makeArgs({
        currentUserId: "u1",
        targetUserId: "u2",
        request: makePostRequest({
          _action: "updateNotificationPreferences",
          enabledTypes: ["hostRsvp"],
        }),
      }),
    );

    expect(result).toEqual({ ok: true });
    const updated = await loader(
      makeArgs({ currentUserId: "u1", targetUserId: "u2" }),
    );
    expect(updated.enabledNotificationTypes).toEqual(["hostRsvp"]);
  });

  it("ignores unknown notification type values", async () => {
    await db
      .insert(userTable)
      .values({ id: "u2", name: "Bob", email: "bob@example.com" });

    const result = await action(
      makeArgs({
        currentUserId: "u1",
        targetUserId: "u2",
        request: makePostRequest({
          _action: "updateNotificationPreferences",
          enabledTypes: ["bogusType"],
        }),
      }),
    );

    expect(result).toEqual({ ok: true });
    const updated = await loader(
      makeArgs({ currentUserId: "u1", targetUserId: "u2" }),
    );
    expect(updated.enabledNotificationTypes).toEqual([]);
  });

  it("lets an admin enable the opt-in newEvent type on another user's account", async () => {
    await db
      .insert(userTable)
      .values({ id: "u2", name: "Bob", email: "bob@example.com" });

    const result = await action(
      makeArgs({
        currentUserId: "u1",
        targetUserId: "u2",
        request: makePostRequest({
          _action: "updateNotificationPreferences",
          enabledTypes: ["newEvent"],
        }),
      }),
    );

    expect(result).toEqual({ ok: true });
    const updated = await loader(
      makeArgs({ currentUserId: "u1", targetUserId: "u2" }),
    );
    expect(updated.enabledNotificationTypes).toEqual(["newEvent"]);
  });
});

// ── action: updateRoles ───────────────────────────────────────────────────────

describe("user-detail action — updateRoles", () => {
  it("saves submitted roles and returns { ok: true }", async () => {
    await db
      .insert(userTable)
      .values({ id: "u2", name: "Bob", email: "bob@example.com" });

    const result = await action(
      makeArgs({
        currentUserId: "u1",
        targetUserId: "u2",
        request: makePostRequest({
          _action: "updateRoles",
          roles: ["superadmin", "showcase_request_admin"],
        }),
      }),
    );

    expect(result).toEqual({ ok: true });

    const updatedRoles = await db.query.userRoles.findMany({
      where: eq(userRolesTable.userId, "u2"),
      columns: { role: true },
    });
    expect(updatedRoles.map((r) => r.role)).toEqual(
      expect.arrayContaining(["superadmin", "showcase_request_admin"]),
    );
  });

  it("silently re-adds superadmin when editing one's own account", async () => {
    await db.insert(userTable).values({
      id: "u1",
      name: "Alice",
      email: "alice@example.com",
    });
    await db
      .insert(userRolesTable)
      .values({ userId: "u1", role: "superadmin" });

    await action(
      makeArgs({
        currentUserId: "u1",
        targetUserId: "u1",
        request: makePostRequest({
          _action: "updateRoles",
          roles: ["showcase_request_admin"],
        }),
      }),
    );

    const updatedRoles = await db.query.userRoles.findMany({
      where: eq(userRolesTable.userId, "u1"),
      columns: { role: true },
    });
    expect(updatedRoles.map((r) => r.role)).toEqual(
      expect.arrayContaining(["superadmin", "showcase_request_admin"]),
    );
  });

  it("does not duplicate superadmin when editing self with it already present", async () => {
    await db.insert(userTable).values({
      id: "u1",
      name: "Alice",
      email: "alice@example.com",
    });
    await db
      .insert(userRolesTable)
      .values({ userId: "u1", role: "superadmin" });

    await action(
      makeArgs({
        currentUserId: "u1",
        targetUserId: "u1",
        request: makePostRequest({
          _action: "updateRoles",
          roles: ["superadmin"],
        }),
      }),
    );

    const updatedRoles = await db.query.userRoles.findMany({
      where: eq(userRolesTable.userId, "u1"),
      columns: { role: true },
    });
    const superadminCount = updatedRoles.filter(
      (r) => r.role === "superadmin",
    ).length;
    expect(superadminCount).toBe(1);
  });
});

// ── action: toggleEmailVerification ──────────────────────────────────────────

describe("user-detail action — toggleEmailVerification", () => {
  it("flips emailVerified from true to false and returns { ok: true }", async () => {
    await db.insert(userTable).values({
      id: "u2",
      name: "Bob",
      email: "bob@example.com",
      emailVerified: true,
    });

    const result = await action(
      makeArgs({
        currentUserId: "u1",
        targetUserId: "u2",
        request: makePostRequest({ _action: "toggleEmailVerification" }),
      }),
    );

    expect(result).toEqual({ ok: true });

    const updated = await db.query.user.findFirst({
      where: eq(userTable.id, "u2"),
    });
    expect(updated?.emailVerified).toBe(false);
  });

  it("flips emailVerified from false to true", async () => {
    await db.insert(userTable).values({
      id: "u2",
      name: "Bob",
      email: "bob@example.com",
      emailVerified: false,
    });

    await action(
      makeArgs({
        currentUserId: "u1",
        targetUserId: "u2",
        request: makePostRequest({ _action: "toggleEmailVerification" }),
      }),
    );

    const updated = await db.query.user.findFirst({
      where: eq(userTable.id, "u2"),
    });
    expect(updated?.emailVerified).toBe(true);
  });

  it("throws 404 when the user is not found", async () => {
    await expect(
      action(
        makeArgs({
          currentUserId: "u1",
          targetUserId: "u999",
          request: makePostRequest({ _action: "toggleEmailVerification" }),
        }),
      ),
    ).rejects.toMatchObject({ status: 404 });
  });
});

// ── action: deleteUser ────────────────────────────────────────────────────────

describe("user-detail action — deleteUser", () => {
  it("deletes the user and redirects to /admin/users", async () => {
    await db
      .insert(userTable)
      .values({ id: "u2", name: "Bob", email: "bob@example.com" });

    const result = await action(
      makeArgs({
        currentUserId: "u1",
        targetUserId: "u2",
        request: makePostRequest({ _action: "deleteUser" }),
      }),
    );

    expect(result).toBeInstanceOf(Response);
    expect((result as Response).status).toBe(302);
    expect((result as Response).headers.get("Location")).toBe("/admin/users");

    const deleted = await db.query.user.findFirst({
      where: eq(userTable.id, "u2"),
    });
    expect(deleted).toBeUndefined();
  });

  it("throws 403 when attempting to delete one's own account", async () => {
    await expect(
      action(
        makeArgs({
          currentUserId: "u1",
          targetUserId: "u1",
          request: makePostRequest({ _action: "deleteUser" }),
        }),
      ),
    ).rejects.toMatchObject({ status: 403 });
  });
});

// ── action: deactivateUser / reactivateUser ───────────────────────────────────

describe("user-detail action — deactivateUser / reactivateUser", () => {
  it("suspends the account and ends its sessions, then reactivates it", async () => {
    await db
      .insert(userTable)
      .values({ id: "u2", name: "Bob", email: "bob@example.com" });
    await db.insert(sessionTable).values({
      id: "s1",
      token: "t1",
      userId: "u2",
      expiresAt: new Date(Date.now() + 100000),
    });

    await action(
      makeArgs({
        currentUserId: "u1",
        targetUserId: "u2",
        request: makePostRequest({ _action: "deactivateUser" }),
      }),
    );
    const suspended = await db.query.user.findFirst({
      where: eq(userTable.id, "u2"),
    });
    expect(suspended?.banned).toBe(true);
    expect(await db.select().from(sessionTable)).toHaveLength(0);

    await action(
      makeArgs({
        currentUserId: "u1",
        targetUserId: "u2",
        request: makePostRequest({ _action: "reactivateUser" }),
      }),
    );
    const reactivated = await db.query.user.findFirst({
      where: eq(userTable.id, "u2"),
    });
    expect(reactivated?.banned).toBe(false);
  });

  it("throws 403 when attempting to suspend one's own account", async () => {
    await expect(
      action(
        makeArgs({
          currentUserId: "u1",
          targetUserId: "u1",
          request: makePostRequest({ _action: "deactivateUser" }),
        }),
      ),
    ).rejects.toMatchObject({ status: 403 });
  });
});

// ── action: unknown _action ───────────────────────────────────────────────────

describe("user-detail action — unknown _action", () => {
  it("throws a 400 response", async () => {
    await expect(
      action(
        makeArgs({
          currentUserId: "u1",
          targetUserId: "u2",
          request: makePostRequest({ _action: "notARealAction" }),
        }),
      ),
    ).rejects.toMatchObject({ status: 400 });
  });
});
