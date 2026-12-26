import {
  vi,
  describe,
  it,
  expect,
  beforeEach,
  beforeAll,
  afterAll,
  afterEach,
} from "vitest";
import { setupDb, teardownDb, resetDb, rollbackDb } from "~/test/db";
import { auth } from "~/lib/auth.server";
import { getUserWithRoles } from "~/lib/auth-user.server";
import { userContext, sessionContext } from "~/lib/auth-context";
import {
  authMiddleware,
  requireAuthMiddleware,
  noAuthMiddleware,
  requireCanAllMiddleware,
  accountSetupMiddleware,
  readOnlyWhileImpersonatingMiddleware,
} from "~/lib/auth-middleware";

// Mock the auth server (would hit a real DB/auth service otherwise)
vi.mock("~/lib/auth.server", () => ({
  auth: {
    api: {
      getSession: vi.fn<typeof auth.api.getSession>(),
    },
    // authMiddleware checks that Better Auth signs with BETTER_AUTH_SECRET's current secret
    get $context() {
      return import("~/lib/env").then(({ env }) => ({
        secret: env.BETTER_AUTH_SECRET.split(",")[0],
      }));
    },
  },
}));

// Mock getUserWithRoles — authMiddleware delegates the user-row + roles
// lookup to it; return null by default (test cases override as needed).
vi.mock("~/lib/auth-user.server", () => ({
  getUserWithRoles: vi.fn<typeof getUserWithRoles>().mockResolvedValue(null),
}));

// ── helpers ──────────────────────────────────────────────────────────────────

const mockGetSession = vi.mocked(auth.api.getSession);
const mockGetUserWithRoles = vi.mocked(getUserWithRoles);

/** Create a Request pointing at the given URL (default: http://localhost/admin) */
function makeRequest(url = "http://localhost/admin") {
  return new Request(url);
}

/** Minimal AppLoadContext backed by a Map. */
function makeContext(
  initialUser: unknown = null,
  initialSession: unknown = null,
) {
  const store = new Map<unknown, unknown>([
    [userContext, initialUser],
    [sessionContext, initialSession],
  ]);
  return {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    get: (key: unknown): any => store.get(key),
    set: (key: unknown, value: unknown) => {
      store.set(key, value);
    },
  };
}

// MiddlewareFunction<Response> takes (args, next) — next is the second argument.
const next = () => Promise.resolve(new Response());

/**
 * Build the DataFunctionArgs object expected by MiddlewareFunction.
 * Cast to `any` so tests don't need to supply every required field
 * (params, unstable_pattern, etc.) that the middleware doesn't use.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makeArgs(
  request: Request,
  context: ReturnType<typeof makeContext>,
): any {
  return { request, context, url: new URL(request.url) };
}

// ── authMiddleware ────────────────────────────────────────────────────────────

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

describe("authMiddleware", () => {
  beforeEach(() => vi.clearAllMocks());

  it("delegates to getUserWithRoles and sets user + session in context when a session exists", async () => {
    const session = { id: "s1", userId: "u1" };
    const authUser = {
      id: "u1",
      name: "Alice",
      email: "alice@example.com",
      image: "https://example.com/avatar.png",
      emailVerified: false,
      createdAt: new Date("2024-01-01"),
      updatedAt: new Date("2024-01-01"),
      roles: [],
    };
    mockGetSession.mockResolvedValue({
      headers: new Headers(),
      response: { user: { id: "u1" }, session },
    } as never);
    mockGetUserWithRoles.mockResolvedValue(authUser as never);

    const ctx = makeContext();
    await authMiddleware(makeArgs(makeRequest(), ctx), next);

    expect(mockGetUserWithRoles).toHaveBeenCalledWith("u1");
    expect(ctx.get(userContext)).toEqual(authUser);
    expect(ctx.get(sessionContext)).toEqual(session);
  });

  it("sets user to null when getUserWithRoles can't find a matching user row", async () => {
    mockGetSession.mockResolvedValue({
      headers: new Headers(),
      response: {
        user: { id: "u1" },
        session: { id: "s1", userId: "u1" },
      },
    } as never);
    mockGetUserWithRoles.mockResolvedValue(null);

    const ctx = makeContext();
    await authMiddleware(makeArgs(makeRequest(), ctx), next);

    expect(ctx.get(userContext)).toBeNull();
    expect(ctx.get(sessionContext)).toBeNull();
  });

  it("passes on the cookies Better Auth sets while reading the session", async () => {
    mockGetSession.mockResolvedValue({
      headers: new Headers({ "Set-Cookie": "session_token=renewed; Path=/" }),
      response: null,
    } as never);

    const response = await authMiddleware(
      makeArgs(makeRequest(), makeContext()),
      next,
    );

    expect(response?.headers.getSetCookie()).toEqual([
      "session_token=renewed; Path=/",
    ]);
  });

  it("sets user and session to null and skips the roles lookup when there is no session", async () => {
    mockGetSession.mockResolvedValue({
      headers: new Headers(),
      response: null,
    } as never);

    const ctx = makeContext();
    await authMiddleware(makeArgs(makeRequest(), ctx), next);

    expect(ctx.get(userContext)).toBeNull();
    expect(ctx.get(sessionContext)).toBeNull();
    expect(mockGetUserWithRoles).not.toHaveBeenCalled();
  });
});

// ── requireAuthMiddleware ─────────────────────────────────────────────────────

describe("requireAuthMiddleware", () => {
  it("redirects to /login (with redirect param) when no user in context", async () => {
    const ctx = makeContext(null);
    const result = await requireAuthMiddleware(
      makeArgs(makeRequest("http://localhost/dashboard?tab=1"), ctx),
      next,
    );

    expect(result?.status).toBe(302);
    const location = result?.headers.get("Location") ?? "";
    expect(location).toContain("/login");
    expect(location).toContain(encodeURIComponent("/dashboard?tab=1"));
  });

  it("returns undefined (proceeds) when a user is in context", async () => {
    const ctx = makeContext({ id: "u1" });
    const result = await requireAuthMiddleware(
      makeArgs(makeRequest(), ctx),
      next,
    );

    expect(result).toBeUndefined();
  });
});

// ── noAuthMiddleware ──────────────────────────────────────────────────────────

describe("noAuthMiddleware", () => {
  it("redirects to / when a user is in context", async () => {
    const ctx = makeContext({ id: "u1" });
    const result = await noAuthMiddleware(
      makeArgs(makeRequest("http://localhost/login"), ctx),
      next,
    );

    expect(result?.status).toBe(302);
    expect(result?.headers.get("Location")).toBe("/");
  });

  it("returns undefined (proceeds) when no user in context", async () => {
    const ctx = makeContext(null);
    const result = await noAuthMiddleware(makeArgs(makeRequest(), ctx), next);

    expect(result).toBeUndefined();
  });
});

// ── requireCanAllMiddleware ──────────────────────────────────────────────────

describe("requireCanAllMiddleware", () => {
  it("redirects to /login when no user in context", async () => {
    const middleware = requireCanAllMiddleware("read", "Page");
    const ctx = makeContext(null);
    const result = await middleware(
      makeArgs(makeRequest("http://localhost/admin/cms/pages"), ctx),
      next,
    );

    expect(result?.status).toBe(302);
    const location = result?.headers.get("Location") ?? "";
    expect(location).toContain("/login");
    expect(location).toContain(encodeURIComponent("/admin/cms/pages"));
  });

  it("returns 403 when the user's ability does not allow it", async () => {
    const middleware = requireCanAllMiddleware("read", "Page");
    const ctx = makeContext({ id: "u1", roles: ["banner_admin"] });
    const result = await middleware(makeArgs(makeRequest(), ctx), next);

    expect(result?.status).toBe(403);
  });

  it("proceeds when the user's ability allows it", async () => {
    const middleware = requireCanAllMiddleware("update", "Page");
    const ctx = makeContext({ id: "u1", roles: ["superadmin"] });
    const result = await middleware(makeArgs(makeRequest(), ctx), next);

    expect(result).toBeUndefined();
  });
});

// ── accountSetupMiddleware ────────────────────────────────────────────────────

describe("readOnlyWhileImpersonatingMiddleware", () => {
  const impersonating = { id: "s1", impersonatedBy: "admin1" };
  const ordinary = { id: "s2", impersonatedBy: null };
  const run = (method: string, path: string, session: unknown) =>
    readOnlyWhileImpersonatingMiddleware(
      makeArgs(
        new Request(`http://localhost${path}`, { method }),
        makeContext({ id: "u1" }, session),
      ),
      next,
    );

  it.each(["GET", "HEAD", "OPTIONS"])("lets a %s through", async (method) => {
    expect(await run(method, "/messages", impersonating)).toBeUndefined();
  });

  it.each([
    ["POST", "/events/1/register"],
    ["POST", "/api/auth/change-password"],
    ["POST", "/api/auth/delete-user"],
    ["POST", "/my-account/security.data"],
    ["PUT", "/anything"],
    ["PATCH", "/anything"],
    ["DELETE", "/anything"],
  ])("refuses a %s to %s", async (method, path) => {
    const result = await run(method, path, impersonating);
    expect(result?.status).toBe(403);
    expect(await result?.text()).toMatch(/read-only/);
  });

  it("still lets the session be stopped or signed out", async () => {
    expect(
      await run("POST", "/api/auth/admin/stop-impersonating", impersonating),
    ).toBeUndefined();
    expect(
      await run("POST", "/api/auth/sign-out", impersonating),
    ).toBeUndefined();
  });

  it("does not let the allowlist be reached by a lookalike path", async () => {
    for (const path of [
      "/api/auth/admin/stop-impersonating/extra",
      "/api/auth/sign-out-everywhere",
      "/x/api/auth/sign-out",
    ]) {
      expect((await run("POST", path, impersonating))?.status).toBe(403);
    }
  });

  it("does nothing for an ordinary session, or none", async () => {
    expect(await run("POST", "/events/1/register", ordinary)).toBeUndefined();
    expect(await run("POST", "/events/1/register", null)).toBeUndefined();
  });
});

describe("accountSetupMiddleware", () => {
  it("returns undefined (proceeds) when no user in context", async () => {
    const ctx = makeContext(null);
    const result = await accountSetupMiddleware(
      makeArgs(makeRequest(), ctx),
      next,
    );

    expect(result).toBeUndefined();
  });

  it("returns undefined (proceeds) when the user has completed setup", async () => {
    const ctx = makeContext({
      id: "u1",
      accountSetupCompletedAt: new Date("2024-01-01"),
    });
    const result = await accountSetupMiddleware(
      makeArgs(makeRequest(), ctx),
      next,
    );

    expect(result).toBeUndefined();
  });

  it("leaves an admin viewing as a member who hasn't finished setup alone", async () => {
    const ctx = makeContext(
      { id: "u1", accountSetupCompletedAt: null },
      { id: "s1", impersonatedBy: "admin1" },
    );
    const result = await accountSetupMiddleware(
      makeArgs(makeRequest("http://localhost/my-account"), ctx),
      next,
    );

    expect(result).toBeUndefined();
  });

  it("redirects to /account-setup when setup is incomplete", async () => {
    const ctx = makeContext({ id: "u1", accountSetupCompletedAt: null });
    const result = await accountSetupMiddleware(
      makeArgs(makeRequest("http://localhost/my-account"), ctx),
      next,
    );

    expect(result?.status).toBe(302);
    expect(result?.headers.get("Location")).toBe("/account-setup");
  });

  it("does not redirect when already on /account-setup", async () => {
    const ctx = makeContext({ id: "u1", accountSetupCompletedAt: null });
    const result = await accountSetupMiddleware(
      makeArgs(makeRequest("http://localhost/account-setup"), ctx),
      next,
    );

    expect(result).toBeUndefined();
  });

  it("does not redirect React Router's single-fetch .data request for /account-setup (would otherwise loop forever)", async () => {
    const ctx = makeContext({ id: "u1", accountSetupCompletedAt: null });
    const result = await accountSetupMiddleware(
      makeArgs(makeRequest("http://localhost/account-setup.data"), ctx),
      next,
    );

    expect(result).toBeUndefined();
  });

  it("does not redirect /logout, so an incomplete user can still sign out", async () => {
    const ctx = makeContext({ id: "u1", accountSetupCompletedAt: null });
    const result = await accountSetupMiddleware(
      makeArgs(makeRequest("http://localhost/logout"), ctx),
      next,
    );

    expect(result).toBeUndefined();
  });

  it("does not redirect /api/* routes", async () => {
    const ctx = makeContext({ id: "u1", accountSetupCompletedAt: null });
    const result = await accountSetupMiddleware(
      makeArgs(makeRequest("http://localhost/api/current-user"), ctx),
      next,
    );

    expect(result).toBeUndefined();
  });
});
